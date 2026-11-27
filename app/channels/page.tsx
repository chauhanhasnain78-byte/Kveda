"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Globe,
  MessageSquare,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Package,
  Webhook,
} from "lucide-react";
import { useErp, copyText } from "@/lib/client";
import { CHANNEL_LABEL, fmtCurrency, fmtInt, relativeTime } from "@/lib/format";
import type { Order } from "@/lib/types";
import { Badge, Banner, Card, EmptyState, Spinner, StatCard, cn, statusTone } from "@/components/ui";
import OrderDossier from "@/components/OrderDossier";

const ECOM = ["SHOPIFY", "WOOCOMMERCE", "AMAZON"] as const;
const PAGE_SIZE = 25;

export default function ChannelsPage() {
  const { state, error, loading, refresh } = useErp();
  const [origin, setOrigin] = useState("");
  const [query, setQuery] = useState("");
  const [onlyAtRisk, setOnlyAtRisk] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [dossier, setDossier] = useState<Order | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const channelStats = state?.metrics.channelStats ?? [];
  const products = state?.products ?? [];

  const sellable = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((product) => (onlyAtRisk ? product.available <= 0 : true))
      .filter((product) => (q ? product.name.toLowerCase().includes(q) || product.category.toLowerCase().includes(q) : true))
      .sort((a, b) => a.available - b.available || a.name.localeCompare(b.name));
  }, [products, query, onlyAtRisk]);

  const ecomOrders = useMemo(
    () => (state?.orders ?? []).filter((order) => (ECOM as readonly string[]).includes(order.channel)),
    [state]
  );

  async function copy(value: string, key: string) {
    const ok = await copyText(value);
    if (ok) {
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    }
  }

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Spinner /> Connecting the storefronts…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            E-commerce &amp; multi-channel hub
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            khojati.in · kveda.in · Amazon India FBM, with available-to-sell oversell protection
            against the warehouse ledger.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="emerald" dot>
            {fmtInt(products.reduce((s, p) => s + p.available, 0))} pcs available to sell
          </Badge>
          <button type="button" onClick={() => void refresh()} className="btn-secondary min-h-[36px] px-2.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Sync
          </button>
        </div>
      </div>

      {error && <Banner tone="rose" title="Channel sync">{error}</Banner>}

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {ECOM.map((channel) => {
          const stat = channelStats.find((s) => s.channel === channel);
          const Icon = channel === "SHOPIFY" ? ShoppingBag : channel === "WOOCOMMERCE" ? Store : Package;
          const label = CHANNEL_LABEL[channel];
          return (
            <Card key={channel} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-slate-900 p-2 text-white">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-slate-900">{label.split(" · ")[0]}</p>
                    <p className="text-[10px] uppercase tracking-[0.1em] text-slate-400">
                      {label.split(" · ")[1]}
                    </p>
                  </div>
                </div>
                <Badge tone={stat && stat.pending + stat.packing > 0 ? "amber" : "emerald"} dot>
                  {stat ? stat.pending + stat.packing : 0} open
                </Badge>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md bg-slate-50 py-1.5">
                  <p className="text-[15px] font-semibold tabular text-slate-900">{stat?.ordersToday ?? 0}</p>
                  <p className="text-[9px] uppercase tracking-wide text-slate-500">today</p>
                </div>
                <div className="rounded-md bg-slate-50 py-1.5">
                  <p className="text-[15px] font-semibold tabular text-emerald-700">
                    {stat?.dispatchedToday ?? 0}
                  </p>
                  <p className="text-[9px] uppercase tracking-wide text-slate-500">shipped</p>
                </div>
                <div className="rounded-md bg-slate-50 py-1.5">
                  <p className="text-[15px] font-semibold tabular text-slate-900">
                    {fmtCurrency(stat?.salesValueToday ?? 0)}
                  </p>
                  <p className="text-[9px] uppercase tracking-wide text-slate-500">value</p>
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
                <span>
                  Webhook{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5">
                    /api/webhooks/{channel.toLowerCase()}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => void copy(`${origin}/api/webhooks/${channel.toLowerCase()}`, channel)}
                  className="flex items-center gap-1 font-semibold text-slate-700"
                >
                  {copied === channel ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copied === channel ? "Copied" : "Copy"}
                </button>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {(["WHATSAPP_1", "WHATSAPP_2"] as const).map((channel) => {
          const stat = channelStats.find((s) => s.channel === channel);
          return (
            <Card key={channel} className="p-3.5">
              <div className="flex items-start gap-2.5">
                <span
                  className={cn(
                    "rounded-lg p-2",
                    channel === "WHATSAPP_1" ? "bg-emerald-50 text-emerald-700" : "bg-violet-50 text-violet-700"
                  )}
                >
                  <MessageSquare className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-900">
                    {channel === "WHATSAPP_1" ? "KAP Order & Dispatch 26-27" : "K-Veda Marketing team"}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                    {channel === "WHATSAPP_1"
                      ? "Senders: Shakir Sir, Shehzad Sir, Shahida Aapa — dealer orders, wholesale shorthand and tempo notices."
                      : "Field reps and marketing executives — daily pharmacy samples that auto-link to commercial cartons."}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone="amber">{stat?.pending ?? 0} pending</Badge>
                    <Badge tone="blue">{stat?.packing ?? 0} packing</Badge>
                    <Badge tone="emerald">{stat?.dispatchedToday ?? 0} out today</Badge>
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-2.5 lg:grid-cols-4">
        {[
          { key: "pending", label: "Pending", tone: "amber" as const },
          { key: "packing", label: "Packing", tone: "blue" as const },
          { key: "dispatched", label: "Dispatched", tone: "emerald" as const },
          { key: "hold", label: "On Hold", tone: "violet" as const },
        ].map((stage) => {
          const count = (state?.orders ?? []).filter((o) => o.status === stage.key).length;
          return (
            <div key={stage.key} className="card flex items-center justify-between px-3.5 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {stage.label}
                </p>
                <p className="mt-0.5 text-xl font-semibold tabular text-slate-900">{count}</p>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-300" />
            </div>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-slate-200 p-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-slate-400" />
            <p className="text-xs font-semibold text-slate-700">Available-to-sell protection</p>
          </div>
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(PAGE_SIZE);
              }}
              placeholder="Search catalog"
              className="input h-9 pl-8 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyAtRisk((v) => !v)}
            className={cn(
              "btn min-h-[36px] border px-2.5 text-[11px]",
              onlyAtRisk
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : "border-slate-300 bg-white text-slate-600"
            )}
          >
            <AlertTriangle className="h-3.5 w-3.5" /> Out of sell only
          </button>
          <p className="text-[10px] text-slate-400 sm:ml-auto">
            available = live stock − reserved on active orders
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Product</th>
                <th className="th">Category</th>
                <th className="th text-right">Live stock</th>
                <th className="th text-right">Reserved</th>
                <th className="th text-right">Available to sell</th>
                <th className="th">Storefront status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sellable.slice(0, limit).map((product) => (
                <tr key={product.id} className="hover:bg-slate-50/70">
                  <td className="td">
                    <p className="text-[12px] font-medium leading-snug text-slate-800">{product.name}</p>
                    <p className="text-[10px] text-slate-500">
                      {product.unit} · box of {product.boxPackQuantity}
                    </p>
                  </td>
                  <td className="td">
                    <Badge tone="slate">{product.category}</Badge>
                  </td>
                  <td className="td text-right tabular">{fmtInt(product.stock)}</td>
                  <td className="td text-right tabular text-slate-500">{fmtInt(product.reserved)}</td>
                  <td
                    className={cn(
                      "td text-right text-sm font-semibold tabular",
                      product.available <= 0 ? "text-rose-600" : "text-emerald-700"
                    )}
                  >
                    {fmtInt(product.available)}
                  </td>
                  <td className="td">
                    {product.available <= 0 ? (
                      <Badge tone="rose" dot>
                        Out of sell — oversell blocked
                      </Badge>
                    ) : product.available <= product.reorderLevel ? (
                      <Badge tone="amber" dot>
                        Low — throttled
                      </Badge>
                    ) : (
                      <Badge tone="emerald" dot>
                        Selling live
                      </Badge>
                    )}
                  </td>
                </tr>
              ))}
              {sellable.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={<ShoppingCart className="h-5 w-5" />}
                      title="Nothing in this view"
                      body="Clear the search or the out-of-sell filter."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {sellable.length > limit && (
          <div className="border-t border-slate-200 p-2.5 text-center">
            <button type="button" onClick={() => setLimit((n) => n + PAGE_SIZE)} className="btn-secondary text-xs">
              Show more
            </button>
          </div>
        )}
      </Card>

      <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <p className="text-xs font-semibold text-slate-700">E-commerce order pipeline</p>
            <p className="text-[11px] text-slate-500">{ecomOrders.length} orders</p>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[560px]">
              <thead className="sticky top-0 bg-slate-50">
                <tr>
                  <th className="th">Order</th>
                  <th className="th">Store</th>
                  <th className="th">Lines</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ecomOrders.slice(0, 40).map((order) => (
                  <tr
                    key={order.id}
                    className="cursor-pointer hover:bg-slate-50/70"
                    onClick={() => setDossier(order)}
                  >
                    <td className="td">
                      <p className="text-[12px] font-medium text-slate-800">{order.party}</p>
                      <p className="text-[10px] text-slate-500">
                        {order.orderNo} {order.externalId ? `· ${order.externalId}` : ""}
                      </p>
                    </td>
                    <td className="td text-[11px] text-slate-600">{order.channel}</td>
                    <td className="td text-[11px] tabular">
                      {order.items.length + order.samples.length}
                    </td>
                    <td className="td">
                      <Badge tone={statusTone(order.status)}>{order.status}</Badge>
                    </td>
                    <td className="td text-right text-[10px] text-slate-500">
                      {relativeTime(order.createdAt)}
                    </td>
                  </tr>
                ))}
                {ecomOrders.length === 0 && (
                  <tr>
                    <td colSpan={5} className="td text-slate-500">
                      No storefront orders yet — webhook payloads create them automatically.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Webhook className="h-4 w-4 text-slate-400" /> Webhook endpoints
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Point each platform at its endpoint. Orders are deduplicated by external ID and stock is
            reserved immediately.
          </p>
          <ul className="mt-3 space-y-2">
            {ECOM.map((channel) => {
              const url = `${origin || "https://your-erp-host"}/api/webhooks/${channel.toLowerCase()}`;
              return (
                <li key={channel} className="rounded-lg border border-slate-200 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-slate-700">{channel}</p>
                    <button
                      type="button"
                      onClick={() => void copy(url, `url-${channel}`)}
                      className="flex items-center gap-1 text-[10px] font-semibold text-slate-500"
                    >
                      {copied === `url-${channel}` ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copied === `url-${channel}` ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <code className="mt-1 block break-all rounded bg-slate-50 px-1.5 py-1 text-[10px] text-slate-600">
                    {url}
                  </code>
                </li>
              );
            })}
          </ul>
          <Banner tone="slate" className="mt-3">
            Webhooks are idempotent: a repeated <code>orders/create</code> or status update will not
            duplicate stock reservations.
          </Banner>
        </Card>
      </div>

      <OrderDossier
        open={Boolean(dossier)}
        order={dossier}
        ledger={state?.ledger ?? []}
        onClose={() => setDossier(null)}
      />
    </div>
  );
}
