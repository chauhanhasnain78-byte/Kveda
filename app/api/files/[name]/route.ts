import path from "node:path";
import { NextResponse } from "next/server";
import { readUpload } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const safe = path.basename(decodeURIComponent(name));
  const file = await readUpload(safe);
  if (!file) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `inline; filename="${safe}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
