import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { pin?: string };
  const expected = process.env.EXEC_PIN || "8899";
  const ok = typeof body.pin === "string" && body.pin.trim() === expected;
  return NextResponse.json(
    ok ? { ok: true } : { ok: false, error: "Incorrect PIN." },
    { status: ok ? 200 : 401, headers: { "Cache-Control": "no-store" } }
  );
}
