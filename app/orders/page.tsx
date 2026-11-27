"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Filter,
  Gift,
  Inbox,
  Link2,
  MessageSquare,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useErp, api, post, patch, fileToDataUrl } from "@/lib/client";
import {
  CHANNEL_LABEL,
  CHANNEL_SHORT,
  fmtCurrency,
  fmtDateTime,
  fmtInt,
  relativeTime,
} from "@/lib/format";
import type { Channel, MarketName, Order, ParsedOrder, UnitInput } from "@/lib/types";
import { MARKETS } from "@/lib/types";
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  Field,
  Modal,
  Spinner,
  cn,
  statusTone,
} from "@/components/ui";
import LineBuilder, { newDraftLine, type DraftLine } from "@/components/LineBuilder";
import OrderDossier from "@/components/OrderDossier";

const SAMPLE_TEXT = `1) HAKIMI STORES Crawford Market 9820123456 GSTIN 27AABCK1234F1Z5
4 boxes Roohani Sharbat
90 dzn Sada Surma @34
Free Sample: 12 pcs Colorglo Kajal Brown

2) MOHD AYAZ KHAN Bhiwandi 9876543210
20 dzn Mumtaz Cold Kajal @43
10 dzn K-Veda Neem Soap`;

export default function OrdersPage() {
  const { state, error: syncError, loading, refresh } = useErp();
  const [tab, setTab] = useState<"intake" | "pipeline" | "engines">("intake");

  // Intake
  const [rawText, setRawText] = useState("");
  const [mode, setMode] = useState<"orders" | "sample">("orders");
  const [drafts, setDrafts] = useState<ParsedOrder[]>([]);
  const [parsing, setParsing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [created, setCreated] = useState<string[] | null>(null);

  // Pipeline
  const [filter, setFilter] = useState<"all" | "pending" | "packing" | "dispatched" | "hold">("all");
  const [query, setQuery] = useState("");
  const [dossier, setDossier] = useState<Order | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [invoiceFor, setInvoiceFor] = useState<Order | null>(null);

  // Engines
  const [sampleParty, setSampleParty] = useState("");
  const [sampleMarket, setSampleMarket] = useState<MarketName | "">("Crawford Market");
  const [samplePhone, setSamplePhone] = useState("");
  const [sampleNotes, setSampleNotes] = useState("");
  const [sampleLines, setSampleLines] = useState<DraftLine[]>([{ ...newDraftLine(), qty: 6 }]);
  const [sampleResult, setSampleResult] = useState<{ linked: boolean; order: Order } | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [caption, setCaption] = useState("");
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [invoiceNotice, setInvoiceNotice] = useState<string | null>(null);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);

  const products = state?.products ?? [];
  const orders = state?.orders ?? [];

  const visibleOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders
      .filter((order) => (filter === "all" ? true : order.status === filter))
      .filter((order) =>
        q
          ? order.party.toLowerCase().includes(q) ||
            order.orderNo.toLowerCase().includes(q) ||
            (order.market ?? "").toLowerCase().includes(q)
          : true
      );
  }, [orders, filter, query]);

  async function parse() {
    setParseError(null);
    setCreated(null);
    if (!rawText.trim()) {
      setParseError("Paste a WhatsApp message first.");
      return;
    }
    setParsing(true);
    try {
      const result = await post<{ orders: ParsedOrder[] }>("/api/orders/parse", {
        text: rawText,
        mode,
      });
      if (!result.orders?.length) {
        setParseError(
          "No order blocks detected. Separate multiple orders with 1) 2) or blank lines between parties."
        );
        setDrafts([]);
      } else {
        setDrafts(result.orders);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Parsing failed.");
    } finally {
      setParsing(false);
    }
  }

  function updateDraft(index: number, patchValue: Partial<ParsedOrder>) {
    setDrafts((current) =>
      current.map((draft, i) => (i === index ? { ...draft, ...patchValue } : draft))
    );
  }

  function updateDraftLine(index: number, kind: "items" | "samples", lineIndex: number, next: { qty?: number; unit?: UnitInput }) {
    setDrafts((current) =>
      current.map((draft, i) => {
        if (i !== index) return draft;
        const list = draft[kind].map((line, j) => {
          if (j !== lineIndex) return line;
          const unit = next.unit ?? line.unit;
          const qty = next.qty ?? line.qty;
          const product = products.find((p) => p.id === line.productId);
          const multiplier =
            unit === "dzn" ? 12 : unit === "boxes" ? product?.boxPackQuantity ?? 1 : 1;
          return { ...line, unit, qty, pcs: Math.round(qty * multiplier) };
        });
        return { ...draft, [kind]: list } as ParsedOrder;
      })
    );
  }

  function removeDraftLine(index: number, kind: "items" | "samples", lineIndex: number) {
    setDrafts((current) =>
      current.map((draft, i) =>
        i === index
          ? { ...draft, [kind]: draft[kind].filter((_, j) => j !== lineIndex) } as ParsedOrder
          : draft
      )
    );
  }

  async function createOrders() {
    setCreating(true);
    setParseError(null);
    const createdNumbers: string[] = [];
    try {
      for (const draft of drafts) {
        const items = draft.items
          .filter((line) => line.productId)
          .map((line) => ({
            productId: line.productId as string,
            qty: line.qty,
            unit: line.unit,
            rate: line.rate ?? null,
          }));
        const samples = draft.samples
          .filter((line) => line.productId)
          .map((line) => ({
            productId: line.productId as string,
            qty: line.qty,
            unit: line.unit,
            rate: 0,
          }));
        if (!draft.party.trim() || items.length + samples.length === 0) {
          throw new Error("Every draft needs a party name and at least one matched line.");
        }
        const result = await post<{ order: Order }>("/api/orders", {
          channel: (mode === "sample" ? "WHATSAPP_2" : "WHATSAPP_1") as Channel,
          sender: mode === "sample" ? "K-Veda Marketing" : "Shakir Sir",
          party: draft.party,
          market: draft.market,
          phone: draft.phone,
          gstin: draft.gstin,
          address: draft.address,
          notes: draft.notes,
          items,
          samples,
          rawText: draft.rawText,
          sampleSource: mode === "sample" ? "K-Veda Marketing team" : null,
        });
        createdNumbers.push(result.order.orderNo);
      }
      setCreated(createdNumbers);
      setDrafts([]);
      setRawText("");
      await refresh();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Could not create the orders.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleHold(order: Order) {
    setBusyId(order.id);
    setPipelineError(null);
    try {
      await patch(`/api/orders/${order.id}`, {
        action: order.status === "hold" ? "resume" : "hold",
        actor: "Office",
      });
      await refresh();
    } catch (err) {
      setPipelineError(err instanceof Error ? err.message : "Could not update the order.");
    } finally {
      setBusyId(null);
    }
  }

  async function linkSamples() {
    setSampleError(null);
    setSampleResult(null);
    const samples = sampleLines
      .filter((line) => line.productId && line.qty > 0)
      .map((line) => ({ productId: line.productId, qty: line.qty, unit: line.unit, rate: 0 }));
    if (!sampleParty.trim()) {
      setSampleError("Party name is required so the linker can search the active queue.");
      return;
    }
    if (samples.length === 0) {
      setSampleError("Add at least one free-sample product line.");
      return;
    }
    setLinkBusy(true);
    try {
      const result = await post<{ linked: boolean; order: Order }>("/api/samples", {
        party: sampleParty,
        market: sampleMarket || null,
        phone: samplePhone,
        notes: sampleNotes,
        samples,
        actor: "K-Veda Marketing",
      });
      setSampleResult(result);
      setSampleParty("");
      setSamplePhone("");
      setSampleNotes("");
      setSampleLines([{ ...newDraftLine(), qty: 6 }]);
      await refresh();
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : "Could not link the samples.");
    } finally {
      setLinkBusy(false);
    }
  }

  async function attachInvoice() {
    setInvoiceError(null);
    setInvoiceNotice(null);
    if (!invoiceFor && !caption.trim()) {
      setInvoiceError("Enter the WhatsApp caption/filename, or open an order to attach directly.");
      return;
    }
    setInvoiceBusy(true);
    try {
      const dataUrl = invoiceFile ? await fileToDataUrl(invoiceFile, 2200) : null;
      const result = await post<{ order: Order; autoMatched: boolean }>("/api/invoices", {
        orderId: invoiceFor?.id ?? null,
        caption,
        fileName: invoiceFile?.name || caption || "official-invoice.pdf",
        dataUrl,
      });
      setInvoiceNotice(
        `Bill linked to ${result.order.orderNo} · ${result.order.party}${
          result.autoMatched ? " (auto-matched from caption)" : ""
        }. Floor badge updated to 🧾 Bill Attached.`
      );
      setCaption("");
      setInvoiceFile(null);
      setInvoiceFor(null);
      await refresh();
    } catch (err) {
      setInvoiceError(err instanceof Error ? err.message : "Could not attach the invoice.");
    } finally {
      setInvoiceBusy(false);
    }
  }

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Spinner /> Loading order intake…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Order intake</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            WhatsApp NLP parsing, multi-order splitting, marketing sample linking and PDF bill
            attachment.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="amber" dot>
            {state?.metrics.awaitingBill ?? 0} awaiting bill
          </Badge>
          <Badge tone="blue">{orders.length} orders on file</Badge>
          <button type="button" onClick={() => void refresh()} className="btn-secondary min-h-[36px] px-2.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Sync
          </button>
        </div>
      </div>

      {syncError && <Banner tone="rose">{syncError}</Banner>}

      <div className="flex items-center gap-1 border-b border-slate-200">
        {(
          [
            { key: "intake", label: "WhatsApp parser", icon: MessageSquare },
            { key: "pipeline", label: "Unified pipeline", icon: Inbox },
            { key: "engines", label: "Sample & bill linkers", icon: Link2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "relative flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium transition",
                tab === item.key ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <Icon className="h-4 w-4" /> {item.label}
              {tab === item.key && (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-slate-900" />
              )}
            </button>
          );
        })}
      </div>

      {tab === "intake" && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700">Paste WhatsApp message</p>
              <div className="flex rounded-md border border-slate-200 p-0.5">
                <button
                  type="button"
                  onClick={() => setMode("orders")}
                  className={cn(
                    "rounded px-2 py-1 text-[11px] font-medium",
                    mode === "orders" ? "bg-slate-900 text-white" : "text-slate-500"
                  )}
                >
                  KAP Orders
                </button>
                <button
                  type="button"
                  onClick={() => setMode("sample")}
                  className={cn(
                    "rounded px-2 py-1 text-[11px] font-medium",
                    mode === "sample" ? "bg-violet-600 text-white" : "text-slate-500"
                  )}
                >
                  Marketing
                </button>
              </div>
            </div>
            <textarea
              value={rawText}
              onChange={(event) => setRawText(event.target.value)}
              rows={14}
              placeholder={SAMPLE_TEXT}
              className="w-full resize-y rounded-lg border border-slate-300 bg-white p-3 font-mono text-[12px] leading-relaxed text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_TEXT)}
                className="btn-ghost min-h-[36px] px-2 text-[11px]"
              >
                <Sparkles className="h-3.5 w-3.5" /> Use sample
              </button>
              <span className="text-[11px] text-slate-400">
                {rawText.trim().split(/\s+/).filter(Boolean).length} tokens
              </span>
              <button
                type="button"
                onClick={() => void parse()}
                disabled={parsing}
                className="btn-primary ml-auto min-h-[40px] px-4 text-xs"
              >
                {parsing ? <Spinner /> : <Sparkles className="h-4 w-4" />} Parse orders
              </button>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10px] text-slate-500">
              <span className="rounded bg-slate-50 px-2 py-1.5 ring-1 ring-inset ring-slate-200">
                Units → pcs · dzn ×12 · box ×pack
              </span>
              <span className="rounded bg-slate-50 px-2 py-1.5 ring-1 ring-inset ring-slate-200">
                Multi-order splitting
              </span>
              <span className="rounded bg-slate-50 px-2 py-1.5 ring-1 ring-inset ring-slate-200">
                Sales vs free samples
              </span>
            </div>
          </Card>

          <div className="space-y-2">
            {parseError && <Banner tone="rose">{parseError}</Banner>}
            {created && (
              <Banner tone="emerald" title={`${created.length} order(s) created`}>
                {created.join(" · ")} — now visible on the floor queue with reserved stock.
              </Banner>
            )}
            {drafts.length === 0 && !parseError && (
              <Card>
                <EmptyState
                  icon={<Sparkles className="h-5 w-5" />}
                  title="Drafts appear here"
                  body="Paste a Group 1 message with one or more dealer orders. Each numbered block becomes its own order card; free-sample headers are segregated automatically."
                />
              </Card>
            )}

            {drafts.map((draft, index) => {
              const unmatched = [...draft.items, ...draft.samples].filter((l) => !l.productId);
              return (
                <Card key={`${draft.party}-${index}`} className="overflow-hidden">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-600">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-[9px] text-white">
                        {index + 1}
                      </span>
                      Draft order
                    </p>
                    <button
                      type="button"
                      onClick={() => setDrafts((d) => d.filter((_, i) => i !== index))}
                      className="text-[11px] font-medium text-rose-600"
                    >
                      Remove
                    </button>
                  </div>
                  <div className="space-y-2.5 p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label="Party" required>
                        <input
                          className="input"
                          value={draft.party}
                          onChange={(event) => updateDraft(index, { party: event.target.value })}
                        />
                      </Field>
                      <Field label="Market">
                        <select
                          className="select"
                          value={draft.market ?? ""}
                          onChange={(event) =>
                            updateDraft(index, {
                              market: (event.target.value || null) as MarketName | null,
                            })
                          }
                        >
                          <option value="">Not specified</option>
                          {MARKETS.map((market) => (
                            <option key={market} value={market}>
                              {market}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Phone">
                        <input
                          className="input"
                          value={draft.phone}
                          onChange={(event) => updateDraft(index, { phone: event.target.value })}
                        />
                      </Field>
                      <Field label="GSTIN">
                        <input
                          className="input font-mono text-xs"
                          value={draft.gstin}
                          onChange={(event) => updateDraft(index, { gstin: event.target.value })}
                        />
                      </Field>
                    </div>

                    {(["items", "samples"] as const).map((kind) => (
                      <div key={kind}>
                        <p
                          className={cn(
                            "mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
                            kind === "samples" ? "text-violet-700" : "text-slate-500"
                          )}
                        >
                          {kind === "samples" ? (
                            <>
                              <Gift className="h-3 w-3" /> Free sample items
                            </>
                          ) : (
                            <>
                              <Package className="h-3 w-3" /> Commercial sale items
                            </>
                          )}
                        </p>
                        <div className="space-y-1">
                          {draft[kind].map((line, lineIndex) => (
                            <div
                              key={`${kind}-${lineIndex}`}
                              className={cn(
                                "rounded-md border p-2",
                                line.productId
                                  ? "border-slate-200 bg-white"
                                  : "border-rose-200 bg-rose-50/50"
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-[12px] font-medium leading-snug text-slate-800">
                                    {line.productId ? line.matchedName ?? line.productName : line.raw}
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-slate-500">
                                    {line.productId
                                      ? `Matched ${Math.round(line.confidence * 100)}% · ${line.pcs} pcs`
                                      : "No catalog match — remove this line and add it manually on the floor"}
                                    {line.rate ? ` · ₹${line.rate}` : ""}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-end gap-1">
                                  <input
                                    type="number"
                                    min={1}
                                    value={line.qty}
                                    onChange={(event) =>
                                      updateDraftLine(index, kind, lineIndex, {
                                        qty: Number(event.target.value),
                                      })
                                    }
                                    className="h-8 w-14 rounded-md border border-slate-300 px-1.5 text-[11px]"
                                  />
                                  <select
                                    value={line.unit}
                                    onChange={(event) =>
                                      updateDraftLine(index, kind, lineIndex, {
                                        unit: event.target.value as UnitInput,
                                      })
                                    }
                                    className="h-8 rounded-md border border-slate-300 px-1 text-[11px]"
                                  >
                                    <option value="pcs">pcs</option>
                                    <option value="dzn">dzn</option>
                                    <option value="boxes">boxes</option>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => removeDraftLine(index, kind, lineIndex)}
                                    aria-label="Remove line"
                                    className="flex h-8 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                          {draft[kind].length === 0 && (
                            <p className="text-[11px] text-slate-400">None detected.</p>
                          )}
                        </div>
                      </div>
                    ))}

                    {unmatched.length > 0 && (
                      <Banner tone="rose">
                        {unmatched.length} line(s) could not be matched to the 162-SKU catalog. Edit
                        the message or remove them before creating the order.
                      </Banner>
                    )}
                  </div>
                </Card>
              );
            })}

            {drafts.length > 0 && (
              <div className="sticky bottom-20 z-10 lg:bottom-4">
                <button
                  type="button"
                  onClick={() => void createOrders()}
                  disabled={creating}
                  className="btn-primary w-full py-3 shadow-pop"
                >
                  {creating ? <Spinner /> : <Plus className="h-4 w-4" />}
                  Create {drafts.length} order{drafts.length > 1 ? "s" : ""} ·{" "}
                  {fmtInt(
                    drafts.reduce(
                      (sum, draft) =>
                        sum + [...draft.items, ...draft.samples].reduce((s, l) => s + l.pcs, 0),
                      0
                    )
                  )}{" "}
                  pcs
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "pipeline" && (
        <div className="space-y-2">
          {pipelineError && <Banner tone="rose">{pipelineError}</Banner>}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search party, order number or market"
                className="input pl-9"
              />
            </div>
            <div className="no-scrollbar flex gap-1 overflow-x-auto">
              {(["all", "pending", "packing", "dispatched", "hold"] as const).map((key) => {
                const count =
                  key === "all" ? orders.length : orders.filter((o) => o.status === key).length;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={cn(
                      "flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-medium capitalize transition",
                      filter === key
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600"
                    )}
                  >
                    <Filter className="h-3 w-3" /> {key}
                    <span className={cn("tabular", filter === key ? "text-white/70" : "text-slate-400")}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px]">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="th">Order</th>
                    <th className="th">Channel</th>
                    <th className="th">Market</th>
                    <th className="th">Lines</th>
                    <th className="th">Value</th>
                    <th className="th">Bill</th>
                    <th className="th">Status</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleOrders.map((order) => {
                    const commercial = order.items.reduce((s, l) => s + l.pcs * l.rate, 0);
                    return (
                      <tr key={order.id} className="hover:bg-slate-50/70">
                        <td className="td">
                          <button
                            type="button"
                            onClick={() => setDossier(order)}
                            className="text-left"
                          >
                            <p className="text-[13px] font-semibold text-slate-900">{order.party}</p>
                            <p className="text-[11px] text-slate-500">
                              {order.orderNo} · {relativeTime(order.createdAt)} · {order.sender}
                            </p>
                          </button>
                        </td>
                        <td className="td">
                          <Badge tone="blue">{CHANNEL_SHORT[order.channel]}</Badge>
                        </td>
                        <td className="td text-[12px]">{order.market ?? "Direct"}</td>
                        <td className="td text-[12px] tabular">
                          {order.items.length} sale / {order.samples.length} sample
                        </td>
                        <td className="td text-[12px] tabular">{fmtCurrency(commercial)}</td>
                        <td className="td">
                          {order.invoice ? (
                            <Badge tone="emerald">
                              <FileText className="h-3 w-3" /> Attached
                            </Badge>
                          ) : (
                            <Badge tone="amber">Pending</Badge>
                          )}
                        </td>
                        <td className="td">
                          <div className="flex flex-col gap-1">
                            <Badge tone={statusTone(order.status)}>{order.status}</Badge>
                            {order.lock && (
                              <span className="text-[10px] text-slate-500">
                                🔒 {order.lock.packer}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="td">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setInvoiceFor(order);
                                setTab("engines");
                              }}
                              disabled={order.status === "dispatched"}
                              className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            >
                              Bill
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleHold(order)}
                              disabled={busyId === order.id || order.status === "dispatched"}
                              className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            >
                              {order.status === "hold" ? "Resume" : "Hold"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDossier(order)}
                              className="rounded-md px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                            >
                              Dossier
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleOrders.length === 0 && (
                    <tr>
                      <td colSpan={8}>
                        <EmptyState
                          icon={<Inbox className="h-5 w-5" />}
                          title="No orders in this view"
                          body="Change the status filter or clear the search."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
            {state?.metrics.channelStats.map((channel) => (
              <div key={channel.channel} className="card px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                  {CHANNEL_SHORT[channel.channel]}
                </p>
                <p className="mt-1 text-sm font-semibold tabular text-slate-900">
                  {channel.pending + channel.packing} active
                </p>
                <p className="text-[10px] text-slate-500">{channel.dispatchedToday} out today</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "engines" && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="p-4">
            <div className="flex items-start gap-2">
              <div className="rounded-lg bg-violet-50 p-2 text-violet-700">
                <Gift className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Free-sample auto-linker</h3>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Engine C: looks up the active Group 1 queue. A packing order gets the samples
                  appended to its carton; a dispatched party gets a standalone sample card.
                </p>
              </div>
            </div>

            {sampleError && <Banner tone="rose" className="mt-3">{sampleError}</Banner>}
            {sampleResult && (
              <Banner
                tone={sampleResult.linked ? "emerald" : "amber"}
                className="mt-3"
                title={
                  sampleResult.linked
                    ? "🔔 Linked into the existing carton"
                    : "Standalone sample order created"
                }
              >
                {sampleResult.order.orderNo} · {sampleResult.order.party} —{" "}
                {sampleResult.linked
                  ? "the floor station now shows a 'New Free Sample linked from Marketing Team' alert."
                  : "no active commercial order was found, so a fresh sample card is in the queue."}
              </Banner>
            )}

            <div className="mt-3 space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Party" required>
                  <input
                    className="input"
                    value={sampleParty}
                    onChange={(event) => setSampleParty(event.target.value)}
                    placeholder="e.g. Hakimi Stores"
                  />
                </Field>
                <Field label="Market">
                  <select
                    className="select"
                    value={sampleMarket}
                    onChange={(event) => setSampleMarket(event.target.value as MarketName | "")}
                  >
                    <option value="">Not specified</option>
                    {MARKETS.map((market) => (
                      <option key={market} value={market}>
                        {market}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Rep phone">
                  <input
                    className="input"
                    value={samplePhone}
                    onChange={(event) => setSamplePhone(event.target.value)}
                  />
                </Field>
                <Field label="Note">
                  <input
                    className="input"
                    value={sampleNotes}
                    onChange={(event) => setSampleNotes(event.target.value)}
                    placeholder="Doctor visit samples"
                  />
                </Field>
              </div>
              <div>
                <p className="label">Sample lines</p>
                <LineBuilder
                  products={products}
                  lines={sampleLines}
                  onChange={setSampleLines}
                  addLabel="Add sample line"
                />
              </div>
              <button
                type="button"
                onClick={() => void linkSamples()}
                disabled={linkBusy}
                className="btn-primary w-full"
              >
                {linkBusy ? <Spinner /> : <Link2 className="h-4 w-4" />} Link free samples
              </button>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-start gap-2">
              <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">PDF invoice auto-linker</h3>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Engine D: Shahida Aapa&apos;s bill arrives 10–15 minutes after packing. Paste the
                  caption or filename and the party is fuzzy-matched to an active order.
                </p>
              </div>
            </div>

            {invoiceFor && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs ring-1 ring-inset ring-slate-200">
                <span>
                  Attaching to <span className="font-semibold">{invoiceFor.orderNo}</span> ·{" "}
                  {invoiceFor.party}
                </span>
                <button
                  type="button"
                  onClick={() => setInvoiceFor(null)}
                  className="text-[11px] font-semibold text-slate-500 underline"
                >
                  auto-match instead
                </button>
              </div>
            )}

            {invoiceError && <Banner tone="rose" className="mt-3">{invoiceError}</Banner>}
            {invoiceNotice && <Banner tone="emerald" className="mt-3">{invoiceNotice}</Banner>}

            <div className="mt-3 space-y-2">
              <Field
                label="Invoice caption / filename"
                hint="Example: HAKIMI STORES INV-8842.pdf"
              >
                <input
                  className="input"
                  value={caption}
                  onChange={(event) => setCaption(event.target.value)}
                  placeholder="Paste the WhatsApp caption or PDF filename"
                />
              </Field>
              <Field label="PDF file (optional)" hint="Max 8 MB. The stored file becomes the View PDF link.">
                <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-emerald-400 hover:text-emerald-700">
                  <Upload className="h-4 w-4" />
                  {invoiceFile ? invoiceFile.name : "Choose PDF"}
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    className="hidden"
                    onChange={(event) => setInvoiceFile(event.target.files?.[0] ?? null)}
                  />
                </label>
              </Field>
              <button
                type="button"
                onClick={() => void attachInvoice()}
                disabled={invoiceBusy}
                className="btn-primary w-full"
              >
                {invoiceBusy ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />} Link bill to order
              </button>
              <p className="text-[11px] leading-relaxed text-slate-500">
                The floor badge flips from ⏳ Waiting for Bill to 🧾 Bill Attached and the dossier
                gains the PDF download plus the audit event.
              </p>
            </div>

            <div className="mt-4 rounded-lg bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
              <p className="label">Awaiting bills</p>
              <ul className="space-y-1">
                {orders
                  .filter((o) => !o.invoice && o.status !== "dispatched")
                  .slice(0, 5)
                  .map((order) => (
                    <li key={order.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-slate-600">
                        {order.orderNo} · {order.party}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInvoiceFor(order)}
                        className="flex shrink-0 items-center gap-0.5 font-semibold text-emerald-700"
                      >
                        select <ArrowRight className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                {orders.filter((o) => !o.invoice && o.status !== "dispatched").length === 0 && (
                  <li className="text-[11px] text-slate-500">Every active order has its bill.</li>
                )}
              </ul>
            </div>
          </Card>
        </div>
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
