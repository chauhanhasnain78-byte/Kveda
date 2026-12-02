import { NextResponse } from "next/server";
import { lockOrder, releaseLock, setHold, withDb } from "@/lib/db";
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
    if (action === "lock" && !upper(body.packer)) {
      return NextResponse.json({ error: "Select your packer name first." }, { status: 422 });
    }
    if (!["lock", "release", "hold", "resume"].includes(action)) {
      return NextResponse.json({ error: "Unknown action." }, { status: 422 });
    }

    const order = await withDb((db) => {
      if (action === "lock") return lockOrder(db, id, upper(body.packer));
      if (action === "release") return releaseLock(db, id, actor);
      return setHold(db, id, action === "hold", actor);
    });
    return NextResponse.json({ order });
  } catch (error) {
    return fail(error);
  }
}
