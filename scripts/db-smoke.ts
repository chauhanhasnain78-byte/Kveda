/**
 * Local verification for the durable store, without a Postgres server.
 *
 * Runs the real SQL from lib/pg-store.ts against PGlite (Postgres compiled to
 * WASM) and checks the Supabase Storage request shape with a stubbed fetch.
 *
 *   bun run db:smoke
 */
import { PGlite } from "@electric-sql/pglite";
import {
  ensureSchema,
  loadSnapshot,
  mutateSnapshot,
  seedIfEmpty,
  type SqlRunner,
  type Store,
} from "../lib/pg-store";
import { getObject, putObject } from "../lib/blob";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function stateStoreTests() {
  console.log("state store (PGlite / real Postgres SQL)");
  const pg = new PGlite();
  const sql: SqlRunner = {
    query: (text, params) =>
      pg.query(text, params as unknown[]) as unknown as Promise<{
        rows: Record<string, unknown>[];
      }>,
  };
  let chain: Promise<unknown> = Promise.resolve();
  const store: Store = {
    sql,
    transaction: (run) => {
      const runNow = async () => {
        await sql.query("begin");
        try {
          const result = await run(sql);
          await sql.query("commit");
          return result;
        } catch (error) {
          await sql.query("rollback").catch(() => undefined);
          throw error;
        }
      };
      const next = chain.then(runNow, runNow);
      chain = next.catch(() => undefined);
      return next;
    },
  };

  await ensureSchema(sql);
  await ensureSchema(sql);
  check("schema creation is idempotent", true);

  check("empty table reads as null", (await loadSnapshot(sql)) === null);

  const seed = () => ({ counter: 0, ledger: [] as string[], note: "₹ opening" });
  const seeded = (await seedIfEmpty(sql, seed)) as Record<string, unknown>;
  check("first boot writes the seed", seeded.counter === 0 && seeded.note === "₹ opening");

  const first = await mutateSnapshot<number>(store, seed, async (data) => {
    data.counter = (data.counter as number) + 1;
    (data.ledger as string[]).push("sale");
    return { data, result: data.counter as number };
  });
  check("mutation returns the computed value", first === 1);

  const afterFirst = (await loadSnapshot(sql)) as Record<string, unknown>;
  check(
    "mutation is persisted with unicode intact",
    afterFirst.counter === 1 &&
      (afterFirst.ledger as string[]).length === 1 &&
      afterFirst.note === "₹ opening"
  );

  const revision = await sql.query("select revision from erp_state where id = 1");
  check("revision increments on write", Number(revision.rows[0].revision) === 1, String(revision.rows[0].revision));

  for (let i = 0; i < 3; i += 1) {
    await mutateSnapshot<null>(store, seed, async (data) => {
      (data.ledger as string[]).push(`line-${i}`);
      return { data, result: null };
    });
  }
  const afterMany = (await loadSnapshot(sql)) as Record<string, unknown>;
  check("sequential writes are not lost", (afterMany.ledger as string[]).length === 4);

  let threw = false;
  try {
    await mutateSnapshot<null>(store, seed, async (data) => {
      data.counter = 999;
      throw new Error("boom");
    });
  } catch {
    threw = true;
  }
  const afterRollback = (await loadSnapshot(sql)) as Record<string, unknown>;
  check(
    "a failed mutation rolls back completely",
    threw && afterRollback.counter === 1 && (afterRollback.ledger as string[]).length === 4,
    JSON.stringify({ counter: afterRollback.counter })
  );

  await sql.query("delete from erp_state");
  const reseeded = await mutateSnapshot<number>(store, seed, async (data) => {
    data.counter = (data.counter as number) + 5;
    return { data, result: data.counter as number };
  });
  check("missing row is reseeded then mutated", reseeded === 5);

  await pg.close();
}

async function blobTests() {
  console.log("object storage (Supabase Storage REST, stubbed fetch)");
  process.env.SUPABASE_URL = "https://demo.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";

  const calls: { url: string; init: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    if (url.endsWith("/storage/v1/bucket")) {
      return new Response("already exists", { status: 400 });
    }
    if (init?.method === "POST") return new Response("{}", { status: 200 });
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
  }) as typeof fetch;

  try {
    const bytes = Buffer.from([9, 8, 7, 6]);
    await putObject("1700000000-challan.jpg", bytes, "image/jpeg");

    const upload = calls.find((c) => c.url.includes("/storage/v1/object/"));
    const headers = (upload?.init.headers ?? {}) as Record<string, string>;
    check(
      "upload targets the private bucket",
      upload?.url === "https://demo.supabase.co/storage/v1/object/kveda-files/1700000000-challan.jpg",
      upload?.url
    );
    check("upload sends the service role key", headers.Authorization === "Bearer service-role-key");
    check("upload is an upsert with the right mime", headers["x-upsert"] === "true" && headers["Content-Type"] === "image/jpeg");
    check(
      "upload body carries the file bytes",
      upload?.init.body instanceof Uint8Array && (upload.init.body as Uint8Array).length === 4
    );

    const fetched = await getObject("1700000000-challan.jpg");
    check(
      "download returns bytes and content type",
      fetched?.body.length === 3 && fetched.contentType === "image/jpeg"
    );
  } finally {
    globalThis.fetch = original;
  }
}

await stateStoreTests();
await blobTests();

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
