import { NextResponse } from "next/server";
import { attachInvoice, withDb } from "@/lib/db";
import { fail, upper } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const caption = upper(body.caption);
    const fileName = upper(body.fileName) || "official-invoice.pdf";
    if (!caption && !upper(body.orderId)) {
      return NextResponse.json(
        { error: "Provide the invoice caption/filename, or select an order." },
        { status: 422 }
      );
    }
    const result = await withDb((db) =>
      attachInvoice(db, {
        orderId: upper(body.orderId) || null,
        caption,
        fileName,
        dataUrl: typeof body.dataUrl === "string" ? body.dataUrl : null,
        sender: upper(body.sender) || "Shahida Aapa",
      })
    );
    return NextResponse.json({ order: result.order, autoMatched: result.autoMatched });
  } catch (error) {
    return fail(error);
  }
}
