import { NextResponse } from "next/server";
import { ensureDb, getClientState, linkSamples, withDb } from "@/lib/db";
import { fail, upper } from "@/lib/api";
import { MARKETS, type LineInput, type MarketName, type UnitInput } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const party = upper(body.party);
    if (!party) return NextResponse.json({ error: "Party name is required to link samples." }, { status: 422 });
    const rawSamples = Array.isArray(body.samples) ? body.samples : [];
    const samples: LineInput[] = rawSamples.flatMap((entry): LineInput[] => {
      const line = entry as Record<string, unknown>;
      if (!line?.productId) return [];
      const unit = line.unit === "dzn" || line.unit === "boxes" ? (line.unit as UnitInput) : "pcs";
      return [{ productId: String(line.productId), qty: Number(line.qty) || 1, unit, rate: 0 }];
    });
    if (samples.length === 0) {
      return NextResponse.json({ error: "Add at least one free-sample line." }, { status: 422 });
    }
    const market =
      typeof body.market === "string" && (MARKETS as string[]).includes(body.market)
        ? (body.market as MarketName)
        : null;
    const result = await withDb((db) =>
      linkSamples(db, {
        party,
        samples,
        actor: upper(body.actor) || "Marketing Team",
        notes: upper(body.notes),
        market,
        phone: upper(body.phone),
      })
    );
    return NextResponse.json({
      linked: result.linked,
      order: result.order,
      state: getClientState(await ensureDb()),
    });
  } catch (error) {
    return fail(error);
  }
}
