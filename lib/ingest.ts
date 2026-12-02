import { createOrder, withDb } from "./db";
import { matchProduct } from "./nlp";
import type { Channel, LineInput, OrderInput, UnitInput } from "./types";

export interface NormalizedWebhookLine {
  title: string;
  quantity: number;
  unit?: UnitInput;
  price?: number | null;
  productId?: string | null;
}

export interface NormalizedWebhookOrder {
  externalId: string;
  party: string;
  phone?: string;
  address?: string;
  gstin?: string;
  notes?: string;
  lines: NormalizedWebhookLine[];
}

export async function ingestWebhook(channel: Channel, payload: NormalizedWebhookOrder) {
  return withDb((db) => {
    if (db.orders.some((o) => o.externalId === payload.externalId && o.channel === channel)) {
      return { duplicate: true, order: db.orders.find((o) => o.externalId === payload.externalId) };
    }

    const items: LineInput[] = [];
    const unmatched: string[] = [];
    for (const line of payload.lines) {
      const productId = line.productId || matchProduct(line.title).productId;
      if (!productId) {
        unmatched.push(line.title);
        continue;
      }
      items.push({
        productId,
        qty: Math.max(1, Math.round(line.quantity)),
        unit: line.unit ?? "pcs",
        rate: line.price ?? null,
      });
    }
    if (items.length === 0) {
      const err = new Error(
        `No line item could be matched to the 162-SKU catalog. Unmatched: ${unmatched.join(", ") || "none"}.`
      ) as Error & { status?: number };
      err.status = 422;
      throw err;
    }

    const input: OrderInput = {
      channel,
      sender:
        channel === "AMAZON" ? "Amazon SP-API" : channel === "SHOPIFY" ? "khojati.in" : "kveda.in",
      party: payload.party || "Online Customer",
      market: null,
      phone: payload.phone,
      gstin: payload.gstin,
      address: payload.address,
      notes: payload.notes,
      items,
      samples: [],
      externalId: payload.externalId,
      rawText: JSON.stringify(payload).slice(0, 2000),
    };
    const order = createOrder(db, input);
    if (unmatched.length > 0) {
      order.notes = `${order.notes}${order.notes ? " · " : ""}Unmatched lines skipped: ${unmatched.join(", ")}`;
    }
    return { duplicate: false, order, unmatched };
  });
}
