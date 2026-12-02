import { NextResponse } from "next/server";
import { dispatchOrder, ensureDb, getClientState, withDb } from "@/lib/db";
import { fail, upper } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actor = upper(body.actor) || upper(body.packer);
    if (!actor) return NextResponse.json({ error: "Select the packer who is dispatching." }, { status: 422 });
    const carrier = upper(body.carrier) || "Aarif";
    const { order } = await withDb((db) => dispatchOrder(db, id, actor, carrier));
    return NextResponse.json({
      order,
      waMessage: order.dispatch?.waMessage ?? "",
      state: getClientState(await ensureDb()),
    });
  } catch (error) {
    return fail(error);
  }
}
