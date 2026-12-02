import { NextResponse } from "next/server";
import { ensureDb, productViews } from "@/lib/db";

export const dynamic = "force-dynamic";

function cell(value: string | number | null): string {
  const s = String(value ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET() {
  const products = productViews(await ensureDb());
  const header = [
    "Product Name",
    "Category",
    "Unit",
    "Live Stock (pcs)",
    "Reserved (pcs)",
    "Available To Sell",
    "Reorder Level",
    "Status",
    "Wholesale Rate (INR)",
    "Stock Value (INR)",
    "Barcode",
  ];
  const rows = products
    .slice()
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
    .map((p) =>
      [
        cell(p.name),
        cell(p.category),
        cell(p.unit),
        p.stock,
        p.reserved,
        p.available,
        p.reorderLevel,
        p.status === "reorder" ? "Reorder Now" : "In Stock",
        p.wholesalePrice,
        p.stock * p.wholesalePrice,
        cell(p.barcode ?? ""),
      ].join(",")
    );

  const csv = "\uFEFF" + [header.join(","), ...rows].join("\r\n");
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="khojati-live-stock-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
