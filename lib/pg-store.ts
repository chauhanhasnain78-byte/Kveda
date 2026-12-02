/**
 * Durable state store on Postgres.
 *
 * The whole ERP state lives in a single jsonb row. Every write runs inside a
 * transaction that takes `SELECT ... FOR UPDATE` on that row, so two packers
 * saving at the same moment are serialised instead of overwriting each other.
 *
 * The runner is injected so the exact same statements can be exercised locally
 * against PGlite (Postgres in WASM) without a server.
 */

export interface SqlRunner {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface Store {
  /** Plain query — may use any pooled connection. */
  sql: SqlRunner;
  /** Runs `run` on one dedicated connection inside BEGIN/COMMIT. */
  transaction<T>(run: (tx: SqlRunner) => Promise<T>): Promise<T>;
}

export function hasPostgres(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

const g = globalThis as typeof globalThis & { __kvedaPg?: Promise<Store> };

export function getStore(): Promise<Store> {
  if (g.__kvedaPg) return g.__kvedaPg;
  g.__kvedaPg = createStore();
  return g.__kvedaPg;
}

async function createStore(): Promise<Store> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  const { Pool } = await import("pg");
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/.test(connectionString);
  const pool = new Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Supabase terminates TLS with its own CA; node cannot verify that chain.
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });
  pool.on("error", (error) => console.error("[kveda-db] idle client error", error));
  return {
    sql: pool as unknown as SqlRunner,
    transaction: async (run) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await run(client as unknown as SqlRunner);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export async function ensureSchema(sql: SqlRunner): Promise<void> {
  await sql.query(
    `create table if not exists erp_state (
       id integer primary key,
       revision bigint not null default 0,
       data jsonb not null,
       updated_at timestamptz not null default now()
     )`
  );
}

function parseData(value: unknown): unknown {
  return typeof value === "string" ? JSON.parse(value) : value;
}

async function selectForUpdate(sql: SqlRunner): Promise<unknown | undefined> {
  const res = await sql.query("select data from erp_state where id = $1 for update", [STATE_ID]);
  if (res.rows.length === 0) return undefined;
  return parseData(res.rows[0].data);
}

const STATE_ID = 1;

export async function loadSnapshot(sql: SqlRunner): Promise<unknown | null> {
  const res = await sql.query("select data from erp_state where id = $1", [STATE_ID]);
  if (res.rows.length === 0) return null;
  return parseData(res.rows[0].data);
}

export type Mutate<T> = (
  data: Record<string, unknown>
) => Promise<{ data: Record<string, unknown>; result: T }>;

/**
 * Load → mutate → persist in one locked transaction.
 * `seed` is only invoked when no row exists yet (first boot).
 */
export async function mutateSnapshot<T>(
  store: Store,
  seed: () => Record<string, unknown>,
  run: Mutate<T>
): Promise<T> {
  return store.transaction(async (tx) => {
    let current = await selectForUpdate(tx);
    if (current === undefined) {
      await tx.query(
        `insert into erp_state (id, revision, data) values ($1, 0, $2::jsonb)
         on conflict (id) do nothing`,
        [STATE_ID, JSON.stringify(seed())]
      );
      current = await selectForUpdate(tx);
    }
    const base = (current ?? seed()) as Record<string, unknown>;
    const { data, result } = await run(base);
    await tx.query(
      `update erp_state
          set data = $2::jsonb, revision = revision + 1, updated_at = now()
        where id = $1`,
      [STATE_ID, JSON.stringify(data)]
    );
    return result;
  });
}

/** Write the first snapshot if the table is still empty. */
export async function seedIfEmpty(
  sql: SqlRunner,
  seed: () => Record<string, unknown>
): Promise<unknown> {
  const existing = await loadSnapshot(sql);
  if (existing !== null) return existing;
  await sql.query(
    `insert into erp_state (id, revision, data) values ($1, 0, $2::jsonb)
     on conflict (id) do nothing`,
    [STATE_ID, JSON.stringify(seed())]
  );
  const stored = await loadSnapshot(sql);
  return stored ?? seed();
}
