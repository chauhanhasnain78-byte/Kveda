import { NextResponse } from "next/server";
import { addInward, commit, getClientState, getDb } from "@/lib/db";
import { fail, num, upper } from "@/lib/api";
import type { UnitInput } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const productId = upper(body.productId);
    if (!productId) return NextResponse.json({ error: "Select a product from the catalog." }, { status: 422 });
    const unit: UnitInput =
      body.unit === "dzn" || body.unit === "boxes" ? (body.unit as UnitInput) : "pcs";
    const db = getDb();
    const result = addInward(db, {
      productId,
      qty: num(body.qty),
      unit,
      batch: upper(body.batch),
      challanPhoto: typeof body.challanPhoto === "string" ? body.challanPhoto : null,
      actor: upper(body.actor) || "Inward Desk",
      note: upper(body.note),
    });
    commit(db);
    return NextResponse.json({
      entry: result.entry,
      product: result.product,
      pcs: result.pcs,
      state: getClientState(db),
    });
  } catch (error) {
    return fail(error);
  }
}
