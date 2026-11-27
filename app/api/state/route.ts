import { NextResponse } from "next/server";
import { getClientState, getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = getClientState(getDb());
  return NextResponse.json(state, {
    headers: { "Cache-Control": "no-store" },
  });
}
