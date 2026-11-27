import { NextResponse } from "next/server";
import { commit, createOrder, getDb, listOrders } from "@/lib/db";
import { fail } from "@/lib/api";
import { MARKETS, type Channel, type LineInput, type MarketName, type UnitInput } from "@/lib/types";

export const dynamic = "force-dynamic";

const CHANNELS: Channel[] = [
  "WHATSAPP_1",
  "WHATSAPP_2",
  "SHOPIFY",
  "WOOCOMMERCE",
  "AMAZON",
  "MANUAL",
];

function lines(raw: unknown): LineInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): LineInput[] => {
    const line = entry as Record<string, unknown>;
    if (!line?.productId) return [];
    const unit = line.unit === "dzn" || line.unit === "boxes" ? (line.unit as UnitInput) : "pcs";
    const rate = line.rate === null || line.rate === undefined ? null : Number(line.rate);
    return [
      {
        productId: String(line.productId),
        qty: Number(line.qty),
        unit,
        rate: Number.isFinite(rate as number) ? (rate as number) : null,
      },
    ];
  });
}

export async function GET() {
  const db = getDb();
  return NextResponse.json({ orders: listOrders(db) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const channel = (typeof body.channel === "string" ? body.channel : "MANUAL") as Channel;
    if (!CHANNELS.includes(channel)) {
      return NextResponse.json({ error: "Invalid inflow channel." }, { status: 422 });
    }
    const market =
      typeof body.market === "string" && (MARKETS as string[]).includes(body.market)
        ? (body.market as MarketName)
        : null;
    if (!body.party || typeof body.party !== "string" || !body.party.trim()) {
      return NextResponse.json({ error: "Party / customer name is required." }, { status: 422 });
    }

    const input = {
      channel,
      sender: typeof body.sender === "string" ? body.sender : "Manual",
      party: body.party,
      market,
      phone: typeof body.phone === "string" ? body.phone : "",
      gstin: typeof body.gstin === "string" ? body.gstin : "",
      address: typeof body.address === "string" ? body.address : "",
      notes: typeof body.notes === "string" ? body.notes : "",
      items: lines(body.items),
      samples: lines(body.samples),
      externalId: typeof body.externalId === "string" ? body.externalId : null,
      rawText: typeof body.rawText === "string" ? body.rawText : "",
      sampleSource: typeof body.sampleSource === "string" ? body.sampleSource : null,
      source: "MANUAL" as const,
    };

    const db = getDb();
    const order = createOrder(db, input);
    commit(db);
    return NextResponse.json({ order, state: undefined }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
