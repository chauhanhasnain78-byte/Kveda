import { NextResponse } from "next/server";
import { addReturn, ensureDb, getClientState, withDb } from "@/lib/db";
import { fail, num, upper } from "@/lib/api";
import {
  MARKETS,
  RETURN_REASONS,
  type MarketName,
  type ReturnCondition,
  type ReturnReason,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const market = upper(body.market) as MarketName;
    const reason = upper(body.reason) as ReturnReason;
    if (!(MARKETS as string[]).includes(market)) {
      return NextResponse.json({ error: "Select the market / region the return came from." }, { status: 422 });
    }
    if (!(RETURN_REASONS as string[]).includes(reason)) {
      return NextResponse.json({ error: "Select the rejection reason." }, { status: 422 });
    }
    const condition: ReturnCondition = body.condition === "DAMAGED" ? "DAMAGED" : "RESTOCKABLE";
    const record = await withDb((db) =>
      addReturn(db, {
        party: upper(body.party),
        market,
        reason,
        productId: upper(body.productId),
        batch: upper(body.batch),
        condition,
        qty: num(body.qty),
        actor: upper(body.actor) || "Returns Desk",
        notes: upper(body.notes),
      })
    );
    return NextResponse.json({ record, state: getClientState(await ensureDb()) }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
