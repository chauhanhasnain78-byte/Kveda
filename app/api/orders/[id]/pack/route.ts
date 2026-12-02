import { NextResponse } from "next/server";
import { toggleLine, withDb } from "@/lib/db";
import { fail, upper } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const lineId = upper(body.lineId);
    if (!lineId) return NextResponse.json({ error: "Checklist line is required." }, { status: 422 });
    const packer = upper(body.packer);
    if (!packer) return NextResponse.json({ error: "Select your packer name first." }, { status: 422 });
    const packed = body.packed !== false;
    const via = body.via === "scan" ? "scan" : "tap";
    const order = await withDb((db) => toggleLine(db, id, lineId, packed, packer, via));
    return NextResponse.json({ order });
  } catch (error) {
    return fail(error);
  }
}
