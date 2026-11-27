import { NextResponse } from "next/server";

export function fail(error: unknown): NextResponse {
  const err = error as { status?: number; message?: string; detail?: unknown };
  const status = typeof err?.status === "number" ? err.status : 500;
  if (status >= 500) console.error("[khojati-api]", error);
  return NextResponse.json(
    {
      error: err?.message || "Unexpected server error.",
      ...(err?.detail !== undefined ? { detail: err.detail } : {}),
    },
    { status }
  );
}

export function upper(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function num(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}
