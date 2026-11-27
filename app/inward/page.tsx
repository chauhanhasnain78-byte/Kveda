"use client";

import { useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Factory,
  Image as ImageIcon,
  PackagePlus,
  RefreshCw,
  ScanLine,
  Trash2,
} from "lucide-react";
import { useErp, post, fileToDataUrl } from "@/lib/client";
import { MOVEMENT_LABEL, fmtDateTime, fmtInt, relativeTime } from "@/lib/format";
import type { ProductView, UnitInput } from "@/lib/types";
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  Field,
  Spinner,
} from "@/components/ui";
import ProductPicker from "@/components/ProductPicker";
import BarcodeScanner from "@/components/BarcodeScanner";

export default function InwardPage() {
  const { state, error: syncError, loading, refresh } = useErp();
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState<number>(12);
  const [unit, setUnit] = useState<UnitInput>("pcs");
  const [batch, setBatch] = useState("BATCH-NOV-26");
  const [actor, setActor] = useState("Adil");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ product: string; pcs: number; batch: string } | null>(
    null
  );
  const [scannerOpen, setScannerOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const products = state?.products ?? [];
  const product: ProductView | undefined = products.find((p) => p.id === productId);
  const multiplier = unit === "dzn" ? 12 : unit === "boxes" ? product?.boxPackQuantity ?? 12 : 1;
  const pcs = Math.round((Number(qty) || 0) * multiplier);

  const inwardLedger = useMemo(
    () => (state ? state.ledger.filter((entry) => entry.movementType === "FACTORY_INWARD") : []),
    [state]
  );

  async function handlePhoto(file: File | null) {
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file, 1500);
      setPhoto(dataUrl);
      setPhotoName(file.name);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the challan photo.");
    }
  }

  function handleScan(code: string) {
    setScannerOpen(false);
    const match = products.find((p) => p.barcode === code);
    if (match) {
      setProductId(match.id);
      setError(null);
    } else {
      setError(
        `Barcode ${code} is not mapped yet. Choose the product from the catalog — barcodes arrive with the official Excel upload.`
      );
    }
  }

  async function confirm() {
    setError(null);
    setSuccess(null);
    if (!productId) {
      setError("Select the product received from the factory.");
      return;
    }
    if (!qty || qty <= 0) {
      setError("Enter the quantity received.");
      return;
    }
    if (!batch.trim()) {
      setError("Batch number is required for traceability.");
      return;
    }
    if (!photo) {
      setError("Delivery challan photo is mandatory — snap the signed paper before confirming.");
      return;
    }
    setBusy(true);
    try {
      const result = await post<{ product: string; pcs: number; entry: { balanceAfter: number } }>(
        "/api/inward",
        {
          productId,
          qty,
          unit,
          batch: batch.trim(),
          challanPhoto: photo,
          actor,
          note,
        }
      );
      setSuccess({ product: result.product, pcs: result.pcs, batch: batch.trim() });
      setPhoto(null);
      setPhotoName("");
      setNote("");
      setProductId("");
      setQty(12);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Inward failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Spinner /> Opening the inward desk…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Factory stock inward</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Scan or select · quantity &amp; batch · mandatory signed challan photo · live stock
            update everywhere.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="blue">{fmtInt(inwardLedger.length)} inward entries</Badge>
          <button type="button" onClick={() => void refresh()} className="btn-secondary min-h-[36px] px-2.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Sync
          </button>
        </div>
      </div>

      {(error || syncError) && <Banner tone="rose" title="Inward desk">{error || syncError}</Banner>}
      {success && (
        <Banner tone="emerald" title="Stock received and posted to the ledger">
          +{fmtInt(success.pcs)} pcs · {success.product} · batch {success.batch} — available to sell
          on Shopify, WooCommerce, Amazon and the floor immediately.
        </Banner>
      )}

      <div className="grid gap-3 lg:grid-cols-[1.15fr_1fr]">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
              <PackagePlus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">30-second mobile intake</h3>
              <p className="text-[11px] text-slate-500">One product per challan line.</p>
            </div>
          </div>

          <div className="mt-3 space-y-3">
            <Field label="Product" required>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <ProductPicker
                    products={products}
                    value={productId}
                    onChange={(id) => {
                      setProductId(id);
                      setError(null);
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="btn-secondary h-10 shrink-0 px-3"
                  aria-label="Scan barcode"
                >
                  <ScanLine className="h-4 w-4" />
                </button>
              </div>
            </Field>

            {product && (
              <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-200">
                <p className="text-[11px] font-medium text-slate-600">
                  {product.category} · live {fmtInt(product.stock)} pcs · reorder at{" "}
                  {fmtInt(product.reorderLevel)}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  1 box = {product.boxPackQuantity} pcs · batch {product.batch ?? "not recorded"}
                </p>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <Field label="Quantity" required>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(event) => setQty(Number(event.target.value))}
                  className="input"
                />
              </Field>
              <Field label="Unit" required>
                <select
                  value={unit}
                  onChange={(event) => setUnit(event.target.value as UnitInput)}
                  className="select"
                >
                  <option value="pcs">pcs</option>
                  <option value="boxes">boxes</option>
                  <option value="dzn">dzn</option>
                </select>
              </Field>
              <div className="rounded-lg bg-slate-900 px-3 py-2 text-white">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">Deducts</p>
                <p className="mt-0.5 text-lg font-semibold tabular">{fmtInt(pcs)}</p>
                <p className="text-[10px] text-slate-400">pcs received</p>
              </div>
            </div>

            <Field label="Batch number" required hint="e.g. BATCH-NOV-26 — used by returns traceability.">
              <input
                value={batch}
                onChange={(event) => setBatch(event.target.value.toUpperCase())}
                className="input font-mono text-xs"
                placeholder="BATCH-NOV-26"
              />
            </Field>

            <div>
              <span className="label">
                Delivery challan photo <span className="text-rose-500">*</span>
              </span>
              {photo ? (
                <div className="relative overflow-hidden rounded-xl border border-emerald-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo} alt="Delivery challan" className="max-h-56 w-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-slate-900/70 px-3 py-2 text-[11px] text-white">
                    <span className="flex items-center gap-1.5 truncate">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> {photoName || "challan.jpg"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoto(null);
                        setPhotoName("");
                      }}
                      className="flex items-center gap-1 rounded bg-white/10 px-2 py-1 font-medium"
                    >
                      <Trash2 className="h-3 w-3" /> Retake
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex min-h-[104px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 transition hover:border-emerald-400 hover:bg-emerald-50/40 hover:text-emerald-700"
                >
                  <Camera className="h-6 w-6" />
                  <span className="text-xs font-semibold">Snap factory driver&apos;s challan</span>
                  <span className="text-[10px]">Stored as permanent audit proof</span>
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(event) => void handlePhoto(event.target.files?.[0] ?? null)}
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Received by">
                <select value={actor} onChange={(event) => setActor(event.target.value)} className="select">
                  {["Adil", "Faizan", "Hasnain", "Admin", "Inward Desk"].map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Internal note">
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  className="input"
                  placeholder="e.g. 2 cartons torn, recorded"
                />
              </Field>
            </div>

            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy}
              className="btn-primary w-full py-3"
            >
              {busy ? <Spinner /> : <Factory className="h-4 w-4" />} Confirm stock in
            </button>
          </div>
        </Card>

        <div className="space-y-3">
          <Card className="p-4">
            <p className="text-xs font-semibold text-slate-700">Inward safeguards</p>
            <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-slate-600">
              <li className="flex gap-2">
                <ImageIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                The challan photo is written to disk before the ledger entry is committed — no photo,
                no stock.
              </li>
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                Every receipt posts a FACTORY_INWARD movement with balance_before → balance_after.
              </li>
              <li className="flex gap-2">
                <ScanLine className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                Batch numbers are stored against the product and reused by the returns tracker.
              </li>
            </ul>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <p className="text-xs font-semibold text-slate-700">Recent factory receipts</p>
              <p className="text-[11px] text-slate-500">{fmtInt(inwardLedger.length)}</p>
            </div>
            <ul className="scroll-thin max-h-[460px] divide-y divide-slate-100 overflow-y-auto">
              {inwardLedger.slice(0, 40).map((entry) => (
                <li key={entry.id} className="px-4 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-[12px] font-medium leading-snug text-slate-800">
                      {entry.productName}
                    </p>
                    <span className="shrink-0 text-[12px] font-semibold tabular text-emerald-600">
                      +{fmtInt(entry.quantity)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {MOVEMENT_LABEL[entry.movementType]} · {entry.referenceLabel} · {entry.actor} ·{" "}
                    {relativeTime(entry.timestamp)}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    balance {fmtInt(entry.balanceBefore)} → {fmtInt(entry.balanceAfter)} ·{" "}
                    {fmtDateTime(entry.timestamp)}
                  </p>
                </li>
              ))}
              {inwardLedger.length === 0 && (
                <li>
                  <EmptyState
                    icon={<Factory className="h-5 w-5" />}
                    title="No factory receipts yet"
                    body="Confirm the first challan to create a balanced ledger row."
                  />
                </li>
              )}
            </ul>
          </Card>
        </div>
      </div>

      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetect={handleScan}
        title="Scan received product"
        hint="Factory cartons carry the official barcode once the Excel master is uploaded."
      />
    </div>
  );
}
