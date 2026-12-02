import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { ingestWebhook } from "@/lib/ingest";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, any>;
    const addr = body.shipping_address ?? body.billing_address ?? {};
    const customer = body.customer ?? {};
    const lines = Array.isArray(body.line_items) ? body.line_items : [];
    const result = await ingestWebhook("SHOPIFY", {
      externalId: `SHOPIFY-${body.id ?? body.order_number ?? Date.now()}`,
      party:
        [customer.first_name, customer.last_name].filter(Boolean).join(" ") ||
        addr.name ||
        "Shopify Customer",
      phone: customer.phone || addr.phone || "",
      address: [addr.address1, addr.address2, addr.city, addr.province, addr.zip]
        .filter(Boolean)
        .join(", "),
      notes: `Shopify orders/create · financial_status=${body.financial_status ?? "paid"}`,
      lines: lines.map((line: Record<string, any>) => ({
        title: line.title ?? line.name ?? "",
        quantity: Number(line.quantity ?? 1),
        price: Number(line.price ?? 0) || null,
      })),
    });
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return fail(error);
  }
}
