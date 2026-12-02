/**
 * Supabase Storage (S3-compatible object store) for challan photos and
 * invoice PDFs. Uses the REST API directly so no SDK is bundled.
 *
 * Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Optional:     SUPABASE_BUCKET (defaults to kveda-files)
 *
 * The bucket is private; files are served back through /api/files/[name].
 */

const DEFAULT_BUCKET = "kveda-files";

function settings(): { url: string; key: string; bucket: string } | null {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_BUCKET || DEFAULT_BUCKET };
}

export function hasBlobStore(): boolean {
  return settings() !== null;
}

let bucketChecked = false;

async function ensureBucket(cfg: { url: string; key: string; bucket: string }): Promise<void> {
  if (bucketChecked) return;
  const res = await fetch(`${cfg.url}/storage/v1/bucket`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: cfg.bucket, name: cfg.bucket, public: false, file_size_limit: null }),
    cache: "no-store",
  });
  // 400/409 mean the bucket is already there, which is the happy path.
  if (!res.ok && res.status !== 400 && res.status !== 409) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Could not prepare the storage bucket (${res.status}). ${detail}`.trim());
  }
  bucketChecked = true;
}

export async function putObject(name: string, body: Buffer, contentType: string): Promise<void> {
  const cfg = settings();
  if (!cfg) throw new Error("Object storage is not configured.");
  await ensureBucket(cfg);
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${encodeURIComponent(name)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": contentType,
      "x-upsert": "true",
    },
    body: new Uint8Array(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Photo upload failed (${res.status}). ${detail}`.trim());
  }
}

/** Reports whether the configured bucket is actually reachable (used by /api/health). */
export async function checkBucket(): Promise<{ configured: boolean; reachable: boolean; bucket?: string; code?: number }> {
  const cfg = settings();
  if (!cfg) return { configured: false, reachable: false };
  try {
    const res = await fetch(`${cfg.url}/storage/v1/bucket/${cfg.bucket}`, {
      headers: { Authorization: `Bearer ${cfg.key}` },
      cache: "no-store",
    });
    return { configured: true, reachable: res.ok, bucket: cfg.bucket, code: res.status };
  } catch {
    return { configured: true, reachable: false, bucket: cfg.bucket };
  }
}

export async function getObject(
  name: string
): Promise<{ body: Buffer; contentType: string } | null> {
  const cfg = settings();
  if (!cfg) return null;
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${encodeURIComponent(name)}`, {
    headers: { Authorization: `Bearer ${cfg.key}` },
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Photo download failed (${res.status}).`);
  const buffer = Buffer.from(await res.arrayBuffer());
  return {
    body: buffer,
    contentType: res.headers.get("content-type") || "application/octet-stream",
  };
}
