"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  TrendingDown,
} from "lucide-react";
import { useErp, post } from "@/lib/client";
import { fmtCurrency, fmtDateTime, fmtInt, relativeTime } from "@/lib/format";
import { MARKETS, RETURN_REASONS, type MarketName, type ReturnReason } from "@/lib/types";
import { Badge, Banner, Card, EmptyState, Field, Spinner, StatCard, cn } from "@/components/ui";
import ProductPicker from "@/components/ProductPicker";

export default function ReturnsPage() {
  const { state, error: syncError, loading, refresh } = useErp();
  const [party, setParty] = useState("");
  const [market, setMarket] = useState<MarketName>("Crawford Market");
  const [reason, setReason] = useState<ReturnReason>("Customer Refused");
  const [productId, setProductId] = useState("");
  const [batch, setBatch] = useState("");
  const [condition, setCondition] = useState<"RESTOCKABLE" | "DAMAGED">("RESTOCKABLE");
  const [qty, setQty] = useState(12);
  const [actor, setActor] = useState("Adil");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const products = state?.products ?? [];
  const product = products.find((p) => p.id === productId);
  const stats = state?.metrics.returnStats ?? [];

  const maxRate = useMemo(
    () => Math.max(1, ...stats.map((s) => s.rejectionRate)),
    [stats]
  );

  async function submit() {
    setError(null);
    setSuccess(null);
    if (!party.trim()) {
      setError("Party name is required.");
      return;
    }
    if (!productId) {
      setError("Select the returned product.");
      return;
    }
    if (!batch.trim()) {
      setError("Batch number is required for traceability.");
      return;
    }
    if (!qty || qty <= 0) {
      setError("Return quantity must be greater than zero.");
      return;
    }
    setBusy(true);
    try {
      await post("/api/returns", {
        party,
        market,
        reason,
        productId,
        batch: batch.trim(),
        condition,
        qty,
        actor,
        notes,
      });
      setSuccess(
        `${fmtInt(qty)} pcs ${product?.name ?? "product"} from ${party} recorded as ${
          condition === "RESTOCKABLE"
            ? "restockable — live stock incremented"
            : "damaged — quarantined without touching sellable stock"
        }.`
      );
      setParty("");
      setQty(12);
      setBatch("");
      setNotes("");
      setProductId("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the return.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Spinner /> Loading the returns tracker…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Returns &amp; rejections</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Market-wise rejection analytics with restock vs scrap routing through the immutable
            ledger.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="rose">{fmtInt(state?.metrics.totalReturnUnits ?? 0)} pcs returned</Badge>
          <Badge tone="amber">{fmtCurrency(state?.metrics.totalReturnValue ?? 0)} exposure</Badge>
        </div>
      </div>

      {(error || syncError) && <Banner tone="rose" title="Returns desk">{error || syncError}</Banner>}
      {success && <Banner tone="emerald" title="Return posted">{success}</Banner>}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard
          label="Return records"
          value={fmtInt(state?.metrics.totalReturns ?? 0)}
          hint="Across markets and courier RTOs"
          icon={<RotateCcw className="h-4 w-4" />}
          tone="blue"
        />
        <StatCard
          label="Units returned"
          value={fmtInt(state?.metrics.totalReturnUnits ?? 0)}
          hint="Every unit traced to a batch"
          icon={<PackageCheck className="h-4 w-4" />}
          tone="amber"
        />
        <StatCard
          label="Quarantined units"
          value={fmtInt(state?.metrics.quarantineUnits ?? 0)}
          hint="Damaged stock isolated from sellable"
          icon={<ShieldAlert className="h-4 w-4" />}
          tone="rose"
        />
        <StatCard
          label="Value at risk"
          value={fmtCurrency(state?.metrics.totalReturnValue ?? 0)}
          hint="Wholesale value of returned goods"
          icon={<TrendingDown className="h-4 w-4" />}
          tone="slate"
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-rose-50 p-2 text-rose-600">
              <RotateCcw className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Capture a return</h3>
              <p className="text-[11px] text-slate-500">Market · reason · batch · condition</p>
            </div>
          </div>

          <div className="mt-3 space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Party name" required>
                <input
                  value={party}
                  onChange={(event) => setParty(event.target.value)}
                  className="input"
                  placeholder="Dealer / customer"
                />
              </Field>
              <Field label="Market / region" required>
                <select
                  value={market}
                  onChange={(event) => setMarket(event.target.value as MarketName)}
                  className="select"
                >
                  {MARKETS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Rejection reason" required>
                <select
                  value={reason}
                  onChange={(event) => setReason(event.target.value as ReturnReason)}
                  className="select"
                >
                  {RETURN_REASONS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Batch number" required>
                <input
                  value={batch}
                  onChange={(event) => setBatch(event.target.value.toUpperCase())}
                  className="input font-mono text-xs"
                  placeholder="BATCH-OCT-26"
                />
              </Field>
            </div>

            <Field label="Product" required>
              <ProductPicker products={products} value={productId} onChange={setProductId} />
            </Field>

            <div className="grid grid-cols-2 gap-2">
              <Field label="Quantity (pcs)" required>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(event) => setQty(Number(event.target.value))}
                  className="input"
                />
              </Field>
              <Field label="Received by">
                <select value={actor} onChange={(event) => setActor(event.target.value)} className="select">
                  {["Adil", "Faizan", "Hasnain", "Admin", "Returns Desk"].map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div>
              <span className="label">Condition</span>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      key: "RESTOCKABLE",
                      title: "Restockable / resellable",
                      body: "Live sellable stock increments (+).",
                    },
                    {
                      key: "DAMAGED",
                      title: "Damaged / scrap",
                      body: "Quarantined; sellable stock untouched.",
                    },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setCondition(option.key)}
                    className={cn(
                      "min-h-[64px] rounded-lg border p-2.5 text-left transition",
                      condition === option.key
                        ? option.key === "DAMAGED"
                          ? "border-rose-400 bg-rose-50 ring-2 ring-rose-500/15"
                          : "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-500/15"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    )}
                  >
                    <p className="text-[12px] font-semibold text-slate-800">{option.title}</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{option.body}</p>
                  </button>
                ))}
              </div>
            </div>

            <Field label="Notes">
              <input
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="input"
                placeholder="Seal broken, carton crushed in transit…"
              />
            </Field>

            <button type="button" onClick={() => void submit()} disabled={busy} className="btn-primary w-full py-3">
              {busy ? <Spinner /> : <RotateCcw className="h-4 w-4" />} Record return
            </button>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Restockable returns post RETURN_RESTOCK on the SELLABLE account. Damaged returns post
              DAMAGE_WRITE_OFF on QUARANTINE — the invariant balance_after = balance_before + qty
              holds either way.
            </p>
          </div>
        </Card>

        <div className="space-y-3">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <BarChart3 className="h-4 w-4 text-slate-400" /> Rejection rate by market
              </p>
              <span className="text-[10px] text-slate-400">returns ÷ (dispatches + returns)</span>
            </div>
            <ul className="mt-3 space-y-2.5">
              {stats.map((stat) => (
                <li key={stat.market}>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-slate-700">{stat.market}</span>
                    <span
                      className={cn(
                        "font-semibold tabular",
                        stat.rejectionRate >= 25 ? "text-rose-600" : "text-slate-600"
                      )}
                    >
                      {stat.rejectionRate}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        stat.rejectionRate >= 25 ? "bg-rose-500" : "bg-emerald-500"
                      )}
                      style={{ width: `${Math.min(100, (stat.rejectionRate / maxRate) * 100)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">
                    {stat.returns} returns · {fmtInt(stat.units)} pcs · {fmtInt(stat.damagedUnits)}{" "}
                    damaged · {stat.dispatchedOrders} dispatches
                  </p>
                </li>
              ))}
            </ul>
            {stats.some((s) => s.rejectionRate >= 25) && (
              <Banner tone="rose" className="mt-3">
                High-risk lane detected — review packaging and courier handling for the markets above
                25%.
              </Banner>
            )}
          </Card>

          <Card className="p-4">
            <p className="text-xs font-semibold text-slate-700">Quarantine vs restock</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-amber-50 p-2.5 ring-1 ring-inset ring-amber-200">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                  Restocked
                </p>
                <p className="mt-1 text-lg font-semibold tabular text-amber-900">
                  {fmtInt(stats.reduce((s, r) => s + r.restockedUnits, 0))}
                </p>
                <p className="text-[10px] text-amber-700">pcs back on sellable shelves</p>
              </div>
              <div className="rounded-lg bg-rose-50 p-2.5 ring-1 ring-inset ring-rose-200">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                  Damaged / scrap
                </p>
                <p className="mt-1 text-lg font-semibold tabular text-rose-900">
                  {fmtInt(stats.reduce((s, r) => s + r.damagedUnits, 0))}
                </p>
                <p className="text-[10px] text-rose-700">pcs held in quarantine</p>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
          <p className="text-xs font-semibold text-slate-700">Return register</p>
          <p className="text-[11px] text-slate-500">{fmtInt(state?.returns.length ?? 0)} records</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">When</th>
                <th className="th">Party</th>
                <th className="th">Market</th>
                <th className="th">Product</th>
                <th className="th">Batch</th>
                <th className="th">Reason</th>
                <th className="th text-right">Qty</th>
                <th className="th">Condition</th>
                <th className="th text-right">Value</th>
                <th className="th">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(state?.returns ?? []).map((record) => (
                <tr key={record.id} className="hover:bg-slate-50/70">
                  <td className="td whitespace-nowrap text-[11px] text-slate-500">
                    {relativeTime(record.timestamp)}
                    <span className="block text-[10px] text-slate-400">
                      {fmtDateTime(record.timestamp)}
                    </span>
                  </td>
                  <td className="td text-[12px] font-medium text-slate-800">{record.party}</td>
                  <td className="td text-[12px]">{record.market}</td>
                  <td className="td max-w-[230px]">
                    <p className="truncate text-[12px] text-slate-700">{record.productName}</p>
                  </td>
                  <td className="td">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      {record.batch}
                    </span>
                  </td>
                  <td className="td text-[12px]">{record.reason}</td>
                  <td className="td text-right font-semibold tabular">{fmtInt(record.qty)}</td>
                  <td className="td">
                    {record.condition === "RESTOCKABLE" ? (
                      <Badge tone="emerald">
                        <CheckCircle2 className="h-3 w-3" /> Restocked
                      </Badge>
                    ) : (
                      <Badge tone="rose">
                        <AlertTriangle className="h-3 w-3" /> Quarantine
                      </Badge>
                    )}
                  </td>
                  <td className="td text-right text-[12px] tabular">{fmtCurrency(record.value)}</td>
                  <td className="td text-[11px] text-slate-500">{record.actor}</td>
                </tr>
              ))}
              {state?.returns.length === 0 && (
                <tr>
                  <td colSpan={10}>
                    <EmptyState
                      icon={<RotateCcw className="h-5 w-5" />}
                      title="No returns recorded"
                      body="Capture the first market return to begin rejection-rate analytics."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
