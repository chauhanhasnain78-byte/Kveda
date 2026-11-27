import { NextResponse } from "next/server";
import { commit, dispatchOrder, getClientState, getDb } from "@/lib/db";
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
    const db = getDb();
    const { order } = dispatchOrder(db, id, actor, carrier);
    commit(db);
    return NextResponse.json({
      order,
      waMessage: order.dispatch?.waMessage ?? "",
      state: getClientState(db),
    });
  } catch (error) {
    return fail(error);
  }
}
