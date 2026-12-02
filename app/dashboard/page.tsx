"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownToLine,
  Boxes,
  Check,
  ChevronRight,
  ClipboardList,
  Delete,
  Layers,
  Lock,
  PackageCheck,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import { useErp, post } from "@/lib/client";
import { CHANNEL_SHORT, MOVEMENT_LABEL, fmtDateTime, fmtInt, relativeTime } from "@/lib/format";
import type { Order } from "@/lib/types";
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  Modal,
  Spinner,
  StatCard,
  cn,
  statusTone,
} from "@/components/ui";
import OrderDossier from "@/components/OrderDossier";

const PIN_KEY = "khojati.exec.unlocked";
const PAGE_SIZE = 40;

export default function DashboardPage() {
  const router = useRouter();
  const { state, error, loading, refresh, lastSync } = useErp();
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [tab, setTab] = useState<"stock" | "audit">("stock");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [lowOnly, setLowOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [dossier, setDossier] = useState<Order | null>(null);
  const [movementFilter, setMovementFilter] = useState("ALL");

  useEffect(() => {
    try {
      if (sessionStorage.getItem(PIN_KEY) === "1") setUnlocked(true);
    } catch {
      /* storage may be blocked in private mode */
    }
  }, []);

  useEffect(() => {
    if (pin.length !== 4) return;
    let cancelled = false;
    setVerifying(true);
    setPinError(null);
    post<{ ok: boolean }>("/api/auth", { pin })
      .then(() => {
        if (cancelled) return;
        setUnlocked(true);
        setVerifying(false);
        try {
          sessionStorage.setItem(PIN_KEY, "1");
        } catch {
          /* ignore */
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPinError(err instanceof Error ? err.message : "Incorrect PIN.");
        setPin("");
        setVerifying(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pin]);

  const categories = useMemo(() => {
    if (!state) return [];
    return Array.from(new Set(state.products.map((p) => p.category)));
  }, [state]);

  const products = useMemo(() => {
    if (!state) return [];
    const q = query.trim().toLowerCase();
    return state.products
      .filter((p) => (category === "All" ? true : p.category === category))
      .filter((p) => (lowOnly ? p.status === "reorder" : true))
      .filter((p) => (q ? p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) : true))
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }, [state, category, lowOnly, query]);

  const ledger = useMemo(() => {
    if (!state) return [];
    const q = query.trim().toLowerCase();
    return state.ledger.filter((entry) => {
      const typeOk = movementFilter === "ALL" || entry.movementType === movementFilter;
      const queryOk = q
        ? entry.productName.toLowerCase().includes(q) ||
          entry.referenceLabel.toLowerCase().includes(q) ||
          entry.actor.toLowerCase().includes(q)
        : true;
      return typeOk && queryOk;
    });
  }, [state, query, movementFilter]);

  const recentDispatches = useMemo(
    () => (state ? state.orders.filter((o) => o.status === "dispatched").slice(0, 6) : []),
    [state]
  );

  if (!unlocked) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-9rem)] max-w-sm flex-col justify-center">
        <Card className="p-6">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-lg font-semibold tracking-tight">Executive access</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Sir&apos;s dashboard is PIN protected. Enter the 4-digit clearance code to view live
              stock and the immutable audit trail.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-center gap-3">
            {[0, 1, 2, 3].map((index) => (
              <span
                key={index}
                className={cn(
                  "h-3.5 w-3.5 rounded-full border-2 transition",
                  pin.length > index
                    ? "border-slate-900 bg-slate-900"
                    : "border-slate-300 bg-transparent"
                )}
              />
            ))}
          </div>

          {pinError && (
            <p className="mt-3 text-center text-xs font-medium text-rose-600">{pinError}</p>
          )}

          <div className="mt-5 grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => setPin((p) => (p.length < 4 ? p + digit : p))}
                className="flex h-14 items-center justify-center rounded-xl border border-slate-200 bg-white text-lg font-semibold text-slate-800 transition hover:bg-slate-50 active:scale-95"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin("")}
              className="flex h-14 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-slate-50"
              aria-label="Clear PIN"
            >
              <X className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => (p.length < 4 ? p + "0" : p))}
              className="flex h-14 items-center justify-center rounded-xl border border-slate-200 bg-white text-lg font-semibold text-slate-800 transition hover:bg-slate-50 active:scale-95"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => p.slice(0, -1))}
              className="flex h-14 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-slate-50"
              aria-label="Delete digit"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex h-5 items-center justify-center text-xs text-slate-500">
            {verifying ? (
              <span className="flex items-center gap-1.5">
                <Spinner /> Verifying clearance…
              </span>
            ) : (
              "Server-validated · session only"
            )}
          </div>

          <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500 ring-1 ring-inset ring-slate-200">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            No prices or shelf locations are exposed to floor staff; the PIN is verified by the
            server, not the browser.
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700">
            Khojati Ayurvedics · Estd. 1847
          </p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            Executive overview
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {state ? `${fmtInt(state.products.length)} SKUs · ${state.products.length} catalog lines` : "Loading catalog…"}
            {lastSync ? ` · synced ${relativeTime(lastSync.toISOString())}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void refresh()} className="btn-secondary min-h-[38px] px-3 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <a href="/api/export" className="btn-primary min-h-[38px] px-3 text-xs">
            <ArrowDownToLine className="h-3.5 w-3.5" /> Export Excel
          </a>
        </div>
      </div>

      {error && (
        <Banner tone="rose" title="Live sync issue">
          {error}
        </Banner>
      )}
      {loading && !state && (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
          <Spinner /> Opening the warehouse ledger…
        </div>
      )}

      {state && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <StatCard
              label="Total stock units"
              value={fmtInt(state.metrics.totalStockUnits)}
              hint={`${fmtInt(state.metrics.quarantineUnits)} pcs in quarantine`}
              icon={<Boxes className="h-4 w-4" />}
              tone="blue"
            />
            <StatCard
              label="Reorder alerts"
              value={fmtInt(state.metrics.reorderCount)}
              hint="Tap to filter products at or below reorder level"
              icon={<AlertTriangle className="h-4 w-4" />}
              tone={state.metrics.reorderCount > 0 ? "rose" : "emerald"}
              active={lowOnly}
              onClick={() => {
                setTab("stock");
                setCategory("All");
                setLowOnly((v) => !v);
              }}
            />
            <StatCard
              label="Dispatched today"
              value={fmtInt(state.metrics.dispatchedTodayOrders)}
              hint={`${fmtInt(state.metrics.dispatchedTodayUnits)} pcs left the gate`}
              icon={<Truck className="h-4 w-4" />}
              tone="emerald"
            />
            <StatCard
              label="Pending orders"
              value={fmtInt(state.metrics.activeOrders)}
              hint={`${fmtInt(state.metrics.awaitingBill)} awaiting bill · tap to open Order Intake`}
              icon={<ClipboardList className="h-4 w-4" />}
              tone="violet"
              onClick={() => router.push("/orders")}
            />
          </div>

          <div className="flex items-center gap-1 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setTab("stock")}
              className={cn(
                "relative flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium transition",
                tab === "stock" ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <Layers className="h-4 w-4" /> Live Stock
              {tab === "stock" && (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-slate-900" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab("audit")}
              className={cn(
                "relative flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium transition",
                tab === "audit" ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <ShieldCheck className="h-4 w-4" /> Audit Log &amp; Movement History
              {tab === "audit" && (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-slate-900" />
              )}
            </button>
          </div>

          {tab === "stock" && (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setLimit(PAGE_SIZE);
                    }}
                    placeholder="Search product name or category"
                    className="input pl-9"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setLowOnly((v) => !v)}
                  className={cn(
                    "btn min-h-[40px] border text-xs",
                    lowOnly
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  <AlertTriangle className="h-3.5 w-3.5" /> Low stock only
                  {lowOnly && <X className="h-3.5 w-3.5" />}
                </button>
              </div>

              <div className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
                {["All", ...categories].map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setCategory(name);
                      setLimit(PAGE_SIZE);
                    }}
                    className={cn(
                      "whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition",
                      category === name
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>

              <Card className="overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
                  <p className="text-xs font-semibold text-slate-700">
                    {fmtInt(products.length)} products
                  </p>
                  <p className="hidden text-[11px] text-slate-500 sm:block">
                    No prices · no shelf locations · no inward actions
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px]">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="th">Product details</th>
                        <th className="th">Category</th>
                        <th className="th">Live stock</th>
                        <th className="th">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {products.slice(0, limit).map((product) => (
                        <tr key={product.id} className="transition hover:bg-slate-50/70">
                          <td className="td">
                            <p className="text-[13px] font-medium leading-snug text-slate-900">
                              {product.name}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {product.unit} · {fmtInt(product.reserved)} reserved · batch{" "}
                              {product.batch ?? "—"}
                            </p>
                          </td>
                          <td className="td">
                            <Badge tone="slate">{product.category}</Badge>
                          </td>
                          <td className="td">
                            <span
                              className={cn(
                                "text-lg font-semibold tabular",
                                product.status === "reorder" ? "text-rose-600" : "text-slate-900"
                              )}
                            >
                              {fmtInt(product.stock)}
                            </span>
                            <span className="ml-1 text-[11px] text-slate-500">pcs</span>
                          </td>
                          <td className="td">
                            {product.status === "reorder" ? (
                              <Badge tone="rose" dot>
                                Reorder Now
                              </Badge>
                            ) : (
                              <Badge tone="emerald" dot>
                                In Stock
                              </Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                      {products.length === 0 && (
                        <tr>
                          <td colSpan={4}>
                            <EmptyState
                              icon={<Search className="h-5 w-5" />}
                              title="No products match this filter"
                              body="Clear the search or choose another category to see the full 162-SKU catalog."
                              action={
                                <button
                                  type="button"
                                  className="btn-secondary text-xs"
                                  onClick={() => {
                                    setQuery("");
                                    setCategory("All");
                                    setLowOnly(false);
                                  }}
                                >
                                  Reset filters
                                </button>
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {products.length > limit && (
                  <div className="border-t border-slate-200 p-3 text-center">
                    <button
                      type="button"
                      onClick={() => setLimit((n) => n + PAGE_SIZE)}
                      className="btn-secondary text-xs"
                    >
                      Show {Math.min(PAGE_SIZE, products.length - limit)} more
                    </button>
                  </div>
                )}
              </Card>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                    Dispatch dossiers
                  </p>
                  <p className="text-[11px] text-slate-400">Tap any order for the full 360° card</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {recentDispatches.map((order) => (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => setDossier(order)}
                      className="card flex items-center justify-between gap-3 p-3 text-left transition hover:border-slate-300 hover:shadow-pop"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-slate-900">
                          {order.party}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {order.orderNo} · {CHANNEL_SHORT[order.channel]} ·{" "}
                          {fmtInt([...order.items, ...order.samples].reduce((s, l) => s + l.pcs, 0))} pcs
                        </p>
                      </div>
                      <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                        <PackageCheck className="h-3.5 w-3.5" />
                        <ChevronRight className="h-4 w-4 text-slate-300" />
                      </span>
                    </button>
                  ))}
                  {recentDispatches.length === 0 && (
                    <p className="text-xs text-slate-500">No dispatches recorded yet.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "audit" && (
            <div className="space-y-3">
              <Banner tone="slate" title="Immutable double-entry ledger">
                Every stock change stores balance_before and balance_after. Rows are append-only —
                corrections are posted as new AUDIT_CORRECTION movements.
              </Banner>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search product, party or operator"
                    className="input pl-9"
                  />
                </div>
                <select
                  value={movementFilter}
                  onChange={(event) => setMovementFilter(event.target.value)}
                  className="select sm:w-56"
                >
                  <option value="ALL">All movement types</option>
                  {Object.entries(MOVEMENT_LABEL).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr]">
                <Card className="overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                    <p className="text-xs font-semibold text-slate-700">Stock movement ledger</p>
                    <p className="text-[11px] text-slate-500">{fmtInt(ledger.length)} entries</p>
                  </div>
                  <div className="max-h-[540px] overflow-auto">
                    <table className="w-full min-w-[620px]">
                      <thead className="sticky top-0 bg-slate-50">
                        <tr>
                          <th className="th">Time</th>
                          <th className="th">Product</th>
                          <th className="th">Movement</th>
                          <th className="th text-right">Qty</th>
                          <th className="th text-right">Balance</th>
                          <th className="th">Actor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ledger.slice(0, 300).map((entry) => (
                          <tr key={entry.id} className="hover:bg-slate-50/70">
                            <td className="td whitespace-nowrap text-[11px] text-slate-500">
                              {fmtDateTime(entry.timestamp)}
                            </td>
                            <td className="td">
                              <p className="max-w-[240px] truncate text-[12px] font-medium text-slate-800">
                                {entry.productName}
                              </p>
                              <p className="max-w-[240px] truncate text-[11px] text-slate-500">
                                {entry.referenceLabel}
                              </p>
                            </td>
                            <td className="td">
                              <Badge
                                tone={
                                  entry.movementType === "SALE_DISPATCH"
                                    ? "blue"
                                    : entry.movementType === "SAMPLE_DISPATCH"
                                      ? "violet"
                                      : entry.movementType === "DAMAGE_WRITE_OFF"
                                        ? "rose"
                                        : entry.movementType === "FACTORY_INWARD"
                                          ? "emerald"
                                          : entry.movementType === "RETURN_RESTOCK"
                                            ? "amber"
                                            : "slate"
                                }
                              >
                                {MOVEMENT_LABEL[entry.movementType]}
                              </Badge>
                              {entry.account === "QUARANTINE" && (
                                <span className="ml-1 text-[10px] text-slate-400">quarantine</span>
                              )}
                            </td>
                            <td
                              className={cn(
                                "td text-right font-semibold tabular",
                                entry.quantity >= 0 ? "text-emerald-600" : "text-rose-600"
                              )}
                            >
                              {entry.quantity > 0 ? "+" : ""}
                              {fmtInt(entry.quantity)}
                            </td>
                            <td className="td text-right tabular text-[12px] text-slate-600">
                              {fmtInt(entry.balanceBefore)} → {fmtInt(entry.balanceAfter)}
                            </td>
                            <td className="td text-[11px] text-slate-500">{entry.actor}</td>
                          </tr>
                        ))}
                        {ledger.length === 0 && (
                          <tr>
                            <td colSpan={6} className="td text-slate-500">
                              No ledger entries match this filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>

                <div className="space-y-3">
                  <Card className="overflow-hidden">
                    <div className="border-b border-slate-200 px-4 py-2.5">
                      <p className="text-xs font-semibold text-slate-700">Live activity</p>
                    </div>
                    <ul className="scroll-thin max-h-[300px] divide-y divide-slate-100 overflow-y-auto">
                      {state.events.map((event) => (
                        <li key={event.id} className="px-4 py-2.5">
                          <p className="text-[12px] leading-snug text-slate-700">{event.message}</p>
                          <p className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-400">
                            {event.actor} · {relativeTime(event.timestamp)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </Card>

                  <Card className="overflow-hidden">
                    <div className="border-b border-slate-200 px-4 py-2.5">
                      <p className="text-xs font-semibold text-slate-700">Order dossiers</p>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {state.orders.slice(0, 8).map((order) => (
                        <li key={order.id}>
                          <button
                            type="button"
                            onClick={() => setDossier(order)}
                            className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition hover:bg-slate-50"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] font-medium text-slate-800">
                                {order.party}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {order.orderNo} · {relativeTime(order.createdAt)}
                              </span>
                            </span>
                            <span className="flex items-center gap-1.5">
                              <Badge tone={statusTone(order.status)}>{order.status}</Badge>
                              <Check className="h-3.5 w-3.5 text-slate-300" />
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Card>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <OrderDossier
        open={Boolean(dossier)}
        order={dossier}
        ledger={state?.ledger ?? []}
        onClose={() => setDossier(null)}
      />
    </div>
  );
}
