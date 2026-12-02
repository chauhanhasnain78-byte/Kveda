import { NextResponse } from "next/server";
import { ensureSchema, getStore, hasPostgres } from "@/lib/pg-store";
import { checkBucket, hasBlobStore } from "@/lib/blob";

export const dynamic = "force-dynamic";

type DatabaseReport = {
  mode: "postgres" | "file";
  connected: boolean;
  revision?: number | null;
  updatedAt?: string | null;
  bytes?: number | null;
  latencyMs?: number;
  code?: string | null;
};

/**
 * Quick "is this deployment actually talking to Supabase?" probe.
 * Never returns secrets or the connection string.
 */
export async function GET() {
  const started = Date.now();
  let database: DatabaseReport;

  if (hasPostgres()) {
    try {
      const store = await getStore();
      await ensureSchema(store.sql);
      const res = await store.sql.query(
        "select revision, updated_at, pg_column_size(data) as bytes from erp_state where id = 1"
      );
      const row = res.rows[0];
      database = {
        mode: "postgres",
        connected: true,
        revision: row ? Number(row.revision) : null,
        updatedAt: row?.updated_at ? new Date(row.updated_at as string).toISOString() : null,
        bytes: row ? Number(row.bytes) : null,
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      const err = error as Error & { code?: string };
      console.error("[kveda-db] health probe failed", err);
      database = {
        mode: "postgres",
        connected: false,
        latencyMs: Date.now() - started,
        code: err.code ?? null,
      };
    }
  } else {
    database = { mode: "file", connected: false };
  }

  const storage = hasBlobStore() ? await checkBucket() : { configured: false, reachable: false };

  const ok = database.mode === "postgres" && database.connected;

  return NextResponse.json(
    {
      ok,
      // "durable" means writes survive a restart / new serverless instance.
      durable: ok,
      database,
      storage,
      checkedAt: new Date().toISOString(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
