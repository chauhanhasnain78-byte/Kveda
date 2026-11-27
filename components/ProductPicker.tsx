"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ProductView } from "@/lib/types";
import { fmtInt } from "@/lib/format";
import { cn } from "./ui";
import { Search } from "lucide-react";

export default function ProductPicker({
  products,
  value,
  onChange,
  placeholder = "Search 162 products…",
  autoFocus,
}: {
  products: ProductView[];
  value: string;
  onChange: (productId: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const selected = products.find((p) => p.id === value) ?? null;

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = products.slice().sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted.slice(0, 40);
    return sorted
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.barcode ?? "").includes(q)
      )
      .slice(0, 40);
  }, [products, query]);

  return (
    <div ref={boxRef} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          className="input pl-9"
          value={open ? query : selected?.name ?? ""}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setQuery("");
            setOpen(true);
          }}
        />
      </div>
      {open && (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-pop">
          {results.length === 0 && (
            <p className="px-3 py-3 text-xs text-slate-500">No product matches that search.</p>
          )}
          {results.map((product) => (
            <button
              key={product.id}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(product.id);
                setOpen(false);
                setQuery("");
              }}
              className={cn(
                "flex w-full items-start justify-between gap-3 rounded-md px-2.5 py-2 text-left transition hover:bg-slate-100",
                product.id === value && "bg-emerald-50"
              )}
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-slate-800">
                  {product.name}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">{product.category}</span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular",
                  product.status === "reorder"
                    ? "bg-rose-50 text-rose-600"
                    : "bg-slate-100 text-slate-600"
                )}
              >
                {fmtInt(product.stock)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
