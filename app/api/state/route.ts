import { NextResponse } from "next/server";
import { ensureDb, getClientState } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = getClientState(await ensureDb());
  return NextResponse.json(state, {
    headers: { "Cache-Control": "no-store" },
  });
}
