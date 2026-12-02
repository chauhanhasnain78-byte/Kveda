import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { ingestWebhook } from "@/lib/ingest";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, any>;
    const billing = body.billing ?? {};
    const shipping = body.shipping ?? billing;
    const lines = Array.isArray(body.line_items) ? body.line_items : [];
    const result = await ingestWebhook("WOOCOMMERCE", {
      externalId: `WOO-${body.id ?? body.number ?? Date.now()}`,
      party:
        [billing.first_name, billing.last_name].filter(Boolean).join(" ") ||
        `${billing.company ?? ""}`.trim() ||
        "WooCommerce Customer",
      phone: billing.phone || "",
      address: [shipping.address_1, shipping.address_2, shipping.city, shipping.state, shipping.postcode]
        .filter(Boolean)
        .join(", "),
      notes: `WooCommerce woocommerce_order_status_processing · status=${body.status ?? "processing"}`,
      lines: lines.map((line: Record<string, any>) => ({
        title: line.name ?? "",
        quantity: Number(line.quantity ?? 1),
        price: Number(line.price ?? 0) || null,
      })),
    });
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return fail(error);
  }
}
