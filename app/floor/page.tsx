"use client";

import { useEffect, useMemo, useState } from "react";
import confetti from "canvas-confetti";
import {
  ArrowLeft,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileText,
  Gift,
  Lock,
  MessageSquare,
  Package,
  PackageCheck,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ScanLine,
  Truck,
  Unlock,
  UserCheck,
  X,
} from "lucide-react";
import { useErp, post, patch, copyText, beep, haptic } from "@/lib/client";
import {
  CHANNEL_SHORT,
  fmtDateTime,
  fmtInt,
  fmtTime,
  relativeTime,
} from "@/lib/format";
import type { Order, OrderLine } from "@/lib/types";
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  Modal,
  Spinner,
  cn,
  statusTone,
} from "@/components/ui";
import BarcodeScanner from "@/components/BarcodeScanner";
import OrderDossier from "@/components/OrderDossier";

const PACKER_KEY = "khojati.packer";

export default function FloorPage() {
  const { state, error: syncError, loading, refresh } = useErp(2500);
  const [packer, setPacker] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [carrier, setCarrier] = useState("Aarif");
  const [dispatching, setDispatching] = useState(false);
  const [dispatchResult, setDispatchResult] = useState<{ order: Order; message: string } | null>(null);
  const [dossier, setDossier] = useState<Order | null>(null);
  const [queueTab, setQueueTab] = useState<"active" | "dispatched">("active");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PACKER_KEY);
      if (saved && ["Adil", "Faizan", "Hasnain"].includes(saved)) setPacker(saved);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const orders = state?.orders ?? [];
  const selected = selectedId ? orders.find((o) => o.id === selectedId) ?? null : null;

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status === "pending" || o.status === "packing" || o.status === "hold"),
    [orders]
  );
  const dispatchedToday = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === "dispatched" &&
          new Date(o.dispatch?.at ?? o.createdAt).toDateString() === new Date().toDateString()
      ),
    [orders]
  );

  const queue = queueTab === "active" ? activeOrders : dispatchedToday;
  const lockedElsewhere = Boolean(selected?.lock && selected.lock.packer !== packer);
  const lines = selected ? [...selected.items, ...selected.samples] : [];
  const packedCount = lines.filter((l) => l.packed).length;
  const pendingCount = lines.length - packedCount;
  const salePcs = selected ? selected.items.reduce((s, l) => s + l.pcs, 0) : 0;
  const samplePcs = selected ? selected.samples.reduce((s, l) => s + l.pcs, 0) : 0;

  function choosePacker(name: string) {
    setPacker(name);
    setError(null);
    try {
      localStorage.setItem(PACKER_KEY, name);
    } catch {
      /* ignore */
    }
  }

  async function selectOrder(order: Order) {
    setError(null);
    setSelectedId(order.id);
    if (!packer) {
      setError("Select your packer name first — every checklist tick is attributed.");
      return;
    }
    if (order.status === "dispatched") return;
    if (order.lock && order.lock.packer !== packer) {
      setError(`${order.lock.packer} is currently packing this order (Locked).`);
      return;
    }
    if (order.lock?.packer === packer) return;
    try {
      await patch(`/api/orders/${order.id}`, { action: "lock", packer });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not acquire the packing lock.");
      await refresh();
    }
  }

  async function releaseLock() {
    if (!selected || !packer) return;
    try {
      await patch(`/api/orders/${selected.id}`, { action: "release", actor: packer });
      setNotice("Packing lock released — the order is back in the open queue.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not release the lock.");
    }
  }

  async function toggleLine(line: OrderLine, via: "tap" | "scan" = "tap") {
    if (!selected || !packer) {
      setError("Select your packer name first.");
      return;
    }
    if (lockedElsewhere) {
      setError(`${selected.lock?.packer} is currently packing this order (Locked).`);
      return;
    }
    if (selected.status === "dispatched") return;
    try {
      await post(`/api/orders/${selected.id}/pack`, {
        lineId: line.id,
        packer,
        packed: !line.packed,
        via,
      });
      if (!line.packed) {
        beep(1320, 70);
        haptic(25);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the checklist.");
    }
  }

  function handleScan(code: string) {
    setScannerOpen(false);
    if (!selected) return;
    const product = state?.products.find((p) => p.barcode === code);
    const line = product
      ? [...selected.items, ...selected.samples].find((l) => l.productId === product.id)
      : undefined;
    if (!line) {
      beep(280, 220);
      setNotice(`Barcode ${code} is not on this order. Check the carton or use tap verification.`);
      return;
    }
    if (line.packed) {
      setNotice(`${line.productName} is already verified in this box.`);
      return;
    }
    void toggleLine(line, "scan");
  }

  async function setHold(hold: boolean) {
    if (!selected) return;
    try {
      await patch(`/api/orders/${selected.id}`, {
        action: hold ? "hold" : "resume",
        actor: packer || "Floor",
      });
      setNotice(hold ? "Order placed on hold." : "Order resumed into the packing queue.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the order.");
    }
  }

  async function dispatch() {
    if (!selected || !packer) return;
    setDispatching(true);
    setError(null);
    try {
      const result = await post<{ order: Order; waMessage: string }>(
        `/api/orders/${selected.id}/dispatch`,
        { actor: packer, carrier }
      );
      setDispatchResult({ order: result.order, message: result.waMessage });
      setSelectedId(null);
      setCopied(false);
      haptic([40, 50, 80]);
      confetti({
        particleCount: 130,
        spread: 78,
        origin: { y: 0.72 },
        colors: ["#059669", "#10b981", "#f59e0b", "#0f172a", "#ffffff"],
        disableForReducedMotion: true,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dispatch failed.");
    } finally {
      setDispatching(false);
    }
  }

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Spinner /> Opening the floor station…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Warehouse floor</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Dual checklist · hybrid scan/tap verification · collision locks across Adil, Faizan and
            Hasnain.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void refresh()}
            className="btn-secondary min-h-[36px] px-2.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync
          </button>
          <Badge tone="emerald" dot>
            {activeOrders.length} active
          </Badge>
          <Badge tone="slate">{fmtInt(dispatchedToday.length)} dispatched today</Badge>
        </div>
      </div>

      {(error || syncError) && (
        <Banner tone="rose" title="Floor station">
          {error || syncError}
          <button
            type="button"
            onClick={() => setError(null)}
            className="ml-2 text-[11px] font-semibold underline"
          >
            dismiss
          </button>
        </Banner>
      )}
      {notice && (
        <Banner tone="blue" title="Notice">
          {notice}
        </Banner>
      )}

      {/* Packer identity */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            <UserCheck className="h-3.5 w-3.5" /> Packer on duty
          </span>
          <div className="flex flex-1 flex-wrap gap-1.5">
            {(state?.packers ?? ["Adil", "Faizan", "Hasnain"]).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => choosePacker(name)}
                className={cn(
                  "flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition sm:flex-none",
                  packer === name
                    ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                )}
              >
                {packer === name && <Check className="h-4 w-4" />}
                {name}
              </button>
            ))}
          </div>
          {!packer && (
            <span className="text-[11px] font-medium text-amber-700">Required before packing</span>
          )}
        </div>
      </Card>

      <div className="grid gap-3 lg:grid-cols-[340px_1fr]">
        {/* Queue */}
        <div className={cn("space-y-2", selected && "hidden lg:block")}>
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {(["active", "dispatched"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setQueueTab(key)}
                className={cn(
                  "min-h-[36px] flex-1 rounded-md text-xs font-medium transition",
                  queueTab === key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                )}
              >
                {key === "active" ? `Packing queue · ${activeOrders.length}` : `Dispatched · ${dispatchedToday.length}`}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {queue.map((order) => {
              const orderLines = [...order.items, ...order.samples];
              const done = orderLines.filter((l) => l.packed).length;
              const isMine = order.lock?.packer === packer;
              const isLocked = Boolean(order.lock) && !isMine;
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => void selectOrder(order)}
                  className={cn(
                    "card w-full p-3 text-left transition hover:border-slate-300",
                    selectedId === order.id && "border-emerald-500 ring-2 ring-emerald-500/15"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-slate-900">
                        {order.party}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {order.orderNo} · {CHANNEL_SHORT[order.channel]}
                        {order.market ? ` · ${order.market}` : ""}
                      </p>
                    </div>
                    <Badge tone={statusTone(order.status)}>{order.status}</Badge>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Package className="h-3.5 w-3.5" /> {order.items.length} sale ·{" "}
                      {order.samples.length} sample
                    </span>
                    <span className="tabular">
                      {done}/{orderLines.length} checked
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${orderLines.length ? (done / orderLines.length) * 100 : 0}%` }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {order.lock && (
                      <Badge tone={isMine ? "blue" : "amber"}>
                        <Lock className="h-3 w-3" />
                        {isMine ? "You hold the lock" : `${order.lock.packer} packing`}
                      </Badge>
                    )}
                    {order.sampleSource && (
                      <Badge tone="violet">
                        <Gift className="h-3 w-3" /> Samples linked
                      </Badge>
                    )}
                    {order.invoice ? (
                      <Badge tone="emerald">
                        <FileText className="h-3 w-3" /> Bill
                      </Badge>
                    ) : (
                      <Badge tone="slate">No bill yet</Badge>
                    )}
                    {isLocked && <span className="ml-auto text-[10px] text-slate-400">view only</span>}
                  </div>
                </button>
              );
            })}
            {queue.length === 0 && (
              <Card>
                <EmptyState
                  icon={<ClipboardList className="h-5 w-5" />}
                  title={queueTab === "active" ? "Queue is clear" : "Nothing dispatched yet today"}
                  body={
                    queueTab === "active"
                      ? "New WhatsApp, Shopify, WooCommerce and Amazon orders appear here automatically."
                      : "Confirmed gate releases will be listed with their dossier trail."
                  }
                />
              </Card>
            )}
          </div>
        </div>

        {/* Detail */}
        <div className={cn("space-y-3", !selected && "hidden lg:block")}>
          {!selected && (
            <Card className="h-full">
              <EmptyState
                icon={<PackageCheck className="h-6 w-6" />}
                title="Select an order to pack"
                body={
                  packer
                    ? `${packer}, pick a carton from the queue. Selecting it acquires a 30-minute collision lock so no two packers work the same box.`
                    : "Choose your packer name above, then select an order from the queue."
                }
              />
            </Card>
          )}

          {selected && (
            <>
              <div className="flex items-center justify-between gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="btn-secondary min-h-[40px] px-2.5 text-xs"
                >
                  <ArrowLeft className="h-4 w-4" /> Queue
                </button>
                <Badge tone={statusTone(selected.status)}>{selected.status}</Badge>
              </div>

              <Card className="overflow-hidden">
                <div className="border-b border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-base font-semibold text-slate-900">
                          {selected.party}
                        </h3>
                        {selected.market && <Badge tone="slate">{selected.market}</Badge>}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {selected.orderNo} · {CHANNEL_SHORT[selected.channel]} ·{" "}
                        {selected.sender} · {relativeTime(selected.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDossier(selected)}
                        className="btn-secondary min-h-[34px] px-2 text-[11px]"
                      >
                        <ClipboardList className="h-3.5 w-3.5" /> Dossier
                      </button>
                      <button
                        type="button"
                        onClick={() => void setHold(selected.status !== "hold")}
                        className="btn-secondary min-h-[34px] px-2 text-[11px]"
                      >
                        {selected.status === "hold" ? (
                          <>
                            <PlayCircle className="h-3.5 w-3.5" /> Resume
                          </>
                        ) : (
                          <>
                            <PauseCircle className="h-3.5 w-3.5" /> Hold
                          </>
                        )}
                      </button>
                      {selected.lock?.packer === packer && (
                        <button
                          type="button"
                          onClick={() => void releaseLock()}
                          className="btn-ghost min-h-[34px] px-2 text-[11px]"
                        >
                          <Unlock className="h-3.5 w-3.5" /> Release
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {selected.invoice ? (
                      <>
                        <Badge tone="emerald">
                          <FileText className="h-3 w-3" /> Bill attached
                        </Badge>
                        {selected.invoice.url && (
                          <a
                            href={selected.invoice.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] font-semibold text-emerald-700 underline"
                          >
                            View PDF
                          </a>
                        )}
                      </>
                    ) : (
                      <Badge tone="amber">⏳ Waiting for bill</Badge>
                    )}
                    <Badge tone="blue">
                      <Truck className="h-3 w-3" /> {carrier} tempo
                    </Badge>
                    <Badge tone="slate">
                      {fmtInt(salePcs)} sale pcs · {fmtInt(samplePcs)} sample pcs
                    </Badge>
                  </div>
                </div>

                {lockedElsewhere && (
                  <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
                    🟠 {selected.lock?.packer} is currently packing this order (Locked) since{" "}
                    {fmtTime(selected.lock?.at)}. Checklist is read-only to prevent duplicate
                    dispatch.
                  </div>
                )}
                {selected.lock?.packer === packer && !lockedElsewhere && (
                  <div className="border-b border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800">
                    🔒 You hold the packing lock. Other stations see this order as locked.
                  </div>
                )}
                {selected.sampleSource && (
                  <div className="flex items-start gap-2 border-b border-violet-200 bg-violet-50 px-4 py-2.5 text-xs text-violet-800">
                    <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      <span className="font-semibold">New Free Sample linked from Marketing Team!</span>{" "}
                      Added to this carton checklist — pack both boxes together.
                    </span>
                  </div>
                )}

                <div className="space-y-4 p-4">
                  {/* Commercial */}
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-emerald-50/70 px-3 py-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-emerald-800">
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-[9px] text-white">
                          1
                        </span>
                        Commercial sale items
                      </p>
                      <span className="text-[11px] font-medium text-emerald-700">
                        {selected.items.filter((l) => l.packed).length}/{selected.items.length}
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {selected.items.length === 0 && (
                        <li className="px-3 py-3 text-xs text-slate-500">
                          No billed items — this is a sample-only carton.
                        </li>
                      )}
                      {selected.items.map((line) => (
                        <PackLine
                          key={line.id}
                          line={line}
                          disabled={lockedElsewhere || !packer || selected.status === "dispatched"}
                          onToggle={() => void toggleLine(line)}
                        />
                      ))}
                    </ul>
                  </div>

                  {/* Samples */}
                  <div className="overflow-hidden rounded-lg border border-violet-200">
                    <div className="flex items-center justify-between gap-2 border-b border-violet-200 bg-violet-50 px-3 py-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-violet-800">
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-violet-600 text-[9px] text-white">
                          2
                        </span>
                        <Gift className="h-3.5 w-3.5" /> Free sample items
                      </p>
                      <span className="text-[11px] font-medium text-violet-700">
                        {selected.samples.filter((l) => l.packed).length}/{selected.samples.length}
                      </span>
                    </div>
                    <ul className="divide-y divide-violet-100">
                      {selected.samples.length === 0 && (
                        <li className="px-3 py-3 text-xs text-slate-500">
                          No promotional samples on this order.
                        </li>
                      )}
                      {selected.samples.map((line) => (
                        <PackLine
                          key={line.id}
                          line={line}
                          sample
                          disabled={lockedElsewhere || !packer || selected.status === "dispatched"}
                          onToggle={() => void toggleLine(line)}
                        />
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      disabled={!packer || lockedElsewhere || selected.status === "dispatched"}
                      className="btn-secondary flex-1"
                    >
                      <ScanLine className="h-4 w-4" /> Scan barcode
                    </button>
                    <button
                      type="button"
                      onClick={() => void releaseLock()}
                      disabled={selected.lock?.packer !== packer}
                      className="btn-ghost flex-1 text-xs"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Release lock
                    </button>
                  </div>

                  <Banner tone="slate">
                    <span className="flex items-center gap-1.5">
                      <Camera className="h-3.5 w-3.5" /> Camera scanning uses the device
                      BarcodeDetector with beep + haptic. All 162 SKUs currently have no barcode
                      assigned, so tap verification is the primary path until the official Excel is
                      uploaded.
                    </span>
                  </Banner>
                </div>

                <div className="safe-bottom border-t border-slate-200 bg-slate-50/80 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      Verification {packedCount}/{lines.length}
                      {pendingCount > 0 ? ` · ${pendingCount} remaining` : " · complete"}
                    </span>
                    <label className="flex items-center gap-1.5">
                      Carrier
                      <select
                        value={carrier}
                        onChange={(event) => setCarrier(event.target.value)}
                        className="h-8 rounded-md border border-slate-300 bg-white px-1.5 text-[11px]"
                      >
                        <option value="Aarif">Aarif tempo</option>
                        <option value="Self pickup">Self pickup</option>
                        <option value="Blue Dart">Blue Dart</option>
                        <option value="Delhivery">Delhivery</option>
                      </select>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => void dispatch()}
                    disabled={
                      dispatching ||
                      pendingCount > 0 ||
                      !packer ||
                      lockedElsewhere ||
                      selected.status === "dispatched"
                    }
                    className="btn-primary w-full py-3 text-sm"
                  >
                    {dispatching ? (
                      <>
                        <Spinner /> Posting ledger…
                      </>
                    ) : selected.status === "dispatched" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Already dispatched
                      </>
                    ) : (
                      <>
                        <Truck className="h-4 w-4" /> Dispatch &amp; deduct stock
                      </>
                    )}
                  </button>
                  {pendingCount > 0 && (
                    <p className="mt-1.5 text-center text-[11px] text-slate-500">
                      Every box must be verified before the gate release.
                    </p>
                  )}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>

      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetect={handleScan}
        title={selected ? `Scan for ${selected.orderNo}` : "Scan barcode"}
      />

      <Modal
        open={Boolean(dispatchResult)}
        onClose={() => setDispatchResult(null)}
        title="Gate release confirmed"
        subtitle={dispatchResult ? `${dispatchResult.order.orderNo} · ${dispatchResult.order.party}` : ""}
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={async () => {
                if (!dispatchResult) return;
                const ok = await copyText(dispatchResult.message);
                setCopied(ok);
              }}
              className="btn-secondary flex-1"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy message"}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(dispatchResult?.message ?? "")}`}
              target="_blank"
              rel="noreferrer"
              className="btn-primary flex-1"
            >
              <MessageSquare className="h-4 w-4" /> Open WhatsApp
            </a>
          </div>
        }
      >
        {dispatchResult && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-lg bg-emerald-50 p-3 text-emerald-800 ring-1 ring-inset ring-emerald-200">
              <CheckCircle2 className="h-6 w-6 shrink-0" />
              <div>
                <p className="text-sm font-semibold">Stock deducted through the ledger</p>
                <p className="text-[11px]">
                  {fmtInt(
                    [...dispatchResult.order.items, ...dispatchResult.order.samples].reduce(
                      (s, l) => s + l.pcs,
                      0
                    )
                  )}{" "}
                  pcs left {dispatchResult.order.market ?? "the warehouse"} at{" "}
                  {fmtTime(dispatchResult.order.dispatch?.at)}.
                </p>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="label">WhatsApp dispatch confirmation</p>
              <p className="text-[13px] leading-relaxed text-slate-700">{dispatchResult.message}</p>
            </div>
          </div>
        )}
      </Modal>

      <OrderDossier
        open={Boolean(dossier)}
        order={dossier}
        ledger={state?.ledger ?? []}
        onClose={() => setDossier(null)}
      />
    </div>
  );
}

function PackLine({
  line,
  sample,
  disabled,
  onToggle,
}: {
  line: OrderLine;
  sample?: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <li className={cn("flex items-stretch gap-2 px-2", line.packed && "bg-emerald-50/40")}>
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={line.packed}
        className={cn(
          "flex min-h-[56px] flex-1 items-center gap-2.5 rounded-md px-1.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
          !line.packed && "hover:bg-slate-50"
        )}
      >
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 transition",
            line.packed
              ? sample
                ? "border-violet-600 bg-violet-600 text-white"
                : "border-emerald-600 bg-emerald-600 text-white"
              : "border-slate-300 bg-white text-transparent"
          )}
        >
          <Check className="h-4 w-4" strokeWidth={3} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block text-[13px] font-medium leading-snug",
              line.packed ? "text-slate-500 line-through" : "text-slate-800"
            )}
          >
            {line.productName}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">
              {fmtInt(line.qty)} {line.unit}
            </span>
            <span>· {fmtInt(line.pcs)} pcs</span>
            {line.multiplier > 1 && <span>· ×{line.multiplier}</span>}
            {line.packedBy && <span className="text-emerald-700">· {line.packedBy}</span>}
          </span>
        </span>
        {sample && <span className="shrink-0 text-[10px] font-bold text-violet-600">FREE</span>}
      </button>
    </li>
  );
}
