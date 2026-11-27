import { NextResponse } from "next/server";
import { commit, getDb, lockOrder, releaseLock, setHold } from "@/lib/db";
import { fail, upper } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = upper(body.action);
    const actor = upper(body.actor) || upper(body.packer) || "Operator";
    const db = getDb();

    if (action === "lock") {
      if (!upper(body.packer)) {
        return NextResponse.json({ error: "Select your packer name first." }, { status: 422 });
      }
      const order = lockOrder(db, id, upper(body.packer));
      commit(db);
      return NextResponse.json({ order });
    }
    if (action === "release") {
      const order = releaseLock(db, id, actor);
      commit(db);
      return NextResponse.json({ order });
    }
    if (action === "hold" || action === "resume") {
      const order = setHold(db, id, action === "hold", actor);
      commit(db);
      return NextResponse.json({ order });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 422 });
  } catch (error) {
    return fail(error);
  }
}
