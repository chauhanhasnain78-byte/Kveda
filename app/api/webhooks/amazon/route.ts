import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { ingestWebhook } from "@/lib/ingest";

export const dynamic = "force-dynamic";

/** SP-API order feed (FBM). Accepts either the raw SP-API order or a flattened feed item. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, any>;
    const order = body.payload?.Orders?.[0] ?? body.order ?? body;
    const address = order.ShippingAddress ?? order.shippingAddress ?? {};
    const items = order.OrderItems ?? order.orderItems ?? order.items ?? [];
    const result = await ingestWebhook("AMAZON", {
      externalId: `AMAZON-${order.AmazonOrderId ?? order.orderId ?? order.id ?? Date.now()}`,
      party:
        order.BuyerInfo?.BuyerName ||
        order.buyerName ||
        address.Name ||
        address.name ||
        "Amazon Customer",
      phone: address.Phone || address.phone || "",
      address: [address.AddressLine1, address.AddressLine2, address.City, address.StateOrRegion, address.PostalCode]
        .filter(Boolean)
        .join(", "),
      notes: `Amazon SP-API FBM · fulfillment=${order.FulfillmentChannel ?? "MFN"}`,
      lines: items.map((line: Record<string, any>) => ({
        title: line.Title ?? line.title ?? line.SellerSKU ?? "",
        quantity: Number(line.QuantityOrdered ?? line.quantity ?? 1),
        price: Number(line.ItemPrice?.Amount ?? line.itemPrice ?? 0) || null,
      })),
    });
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return fail(error);
  }
}
