import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { ensureDb } from "@/lib/db";
import { parseSampleAnnouncement, parseWhatsAppOrders } from "@/lib/nlp";
import { getProduct } from "@/lib/products";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { text?: string; mode?: string };
    const text = typeof body.text === "string" ? body.text : "";
    if (!text.trim()) {
      return NextResponse.json({ error: "Paste a WhatsApp message or order text first." }, { status: 422 });
    }
    await ensureDb();

    const resolve = (order: ReturnType<typeof parseWhatsAppOrders>[number]) => ({
      ...order,
      items: order.items.map((line) => {
        const product = line.productId ? getProduct(line.productId) : null;
        const multiplier =
          line.unit === "dzn" ? 12 : line.unit === "boxes" ? product?.boxPackQuantity ?? 1 : 1;
        return { ...line, pcs: Math.round(line.qty * multiplier) };
      }),
      samples: order.samples.map((line) => {
        const product = line.productId ? getProduct(line.productId) : null;
        const multiplier =
          line.unit === "dzn" ? 12 : line.unit === "boxes" ? product?.boxPackQuantity ?? 1 : 1;
        return { ...line, pcs: Math.round(line.qty * multiplier) };
      }),
    });

    if (body.mode === "sample") {
      const parsed = parseSampleAnnouncement(text);
      const resolved = resolve({
        ...parsed,
        gstin: "",
        address: "",
        items: [],
        samples: parsed.samples,
        rawText: text,
      });
      return NextResponse.json({ orders: resolved ? [resolved] : [] });
    }

    const orders = parseWhatsAppOrders(text).map(resolve);
    return NextResponse.json({ orders });
  } catch (error) {
    return fail(error);
  }
}
