"use client";

import type { ProductView, UnitInput } from "@/lib/types";
import ProductPicker from "./ProductPicker";
import { Trash2 } from "lucide-react";

export interface DraftLine {
  key: string;
  productId: string;
  qty: number;
  unit: UnitInput;
  rate?: number | null;
}

export function newDraftLine(): DraftLine {
  return {
    key: Math.random().toString(36).slice(2, 10),
    productId: "",
    qty: 1,
    unit: "pcs",
  };
}

export default function LineBuilder({
  lines,
  products,
  onChange,
  showRate = false,
  addLabel = "Add product line",
}: {
  lines: DraftLine[];
  products: ProductView[];
  onChange: (lines: DraftLine[]) => void;
  showRate?: boolean;
  addLabel?: string;
}) {
  const update = (key: string, patch: Partial<DraftLine>) =>
    onChange(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  return (
    <div className="space-y-2">
      {lines.map((line) => {
        const product = products.find((p) => p.id === line.productId);
        const multiplier =
          line.unit === "dzn" ? 12 : line.unit === "boxes" ? product?.boxPackQuantity ?? 12 : 1;
        return (
          <div
            key={line.key}
            className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5"
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <ProductPicker
                  products={products}
                  value={line.productId}
                  onChange={(productId) => update(line.key, { productId })}
                />
              </div>
              <button
                type="button"
                aria-label="Remove line"
                onClick={() => onChange(lines.filter((l) => l.key !== line.key))}
                className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="w-20">
                <span className="label mb-1 text-[10px]">Qty</span>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={line.qty}
                  onChange={(event) => update(line.key, { qty: Number(event.target.value) })}
                  className="input h-9 text-sm"
                />
              </label>
              <label className="w-24">
                <span className="label mb-1 text-[10px]">Unit</span>
                <select
                  value={line.unit}
                  onChange={(event) =>
                    update(line.key, { unit: event.target.value as UnitInput })
                  }
                  className="select h-9 text-sm"
                >
                  <option value="pcs">pcs</option>
                  <option value="dzn">dzn</option>
                  <option value="boxes">boxes</option>
                </select>
              </label>
              {showRate && (
                <label className="w-24">
                  <span className="label mb-1 text-[10px]">Rate ₹</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={line.rate ?? ""}
                    placeholder={product ? String(product.wholesalePrice) : "auto"}
                    onChange={(event) =>
                      update(line.key, {
                        rate: event.target.value === "" ? null : Number(event.target.value),
                      })
                    }
                    className="input h-9 text-sm"
                  />
                </label>
              )}
              <div className="ml-auto pb-1 text-right">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">Deducts</p>
                <p className="text-sm font-semibold tabular text-slate-800">
                  {Math.round(line.qty * multiplier)} pcs
                </p>
              </div>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => onChange([...lines, newDraftLine()])}
        className="btn-secondary w-full border-dashed text-xs"
      >
        + {addLabel}
      </button>
    </div>
  );
}
