"use client";

import type { LedgerEntry, Order } from "@/lib/types";
import {
  CHANNEL_LABEL,
  MOVEMENT_LABEL,
  fmtCurrency,
  fmtDateTime,
  fmtInt,
  fmtTime,
  relativeTime,
} from "@/lib/format";
import { Badge, Banner, Modal, statusTone } from "./ui";
import {
  FileText,
  Gift,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  ReceiptText,
  ShieldCheck,
  Truck,
  User,
} from "lucide-react";

export default function OrderDossier({
  open,
  onClose,
  order,
  ledger,
}: {
  open: boolean;
  onClose: () => void;
  order: Order | null;
  ledger: LedgerEntry[];
}) {
  if (!order) return null;

  const commercial = order.items.reduce((s, l) => s + l.pcs * l.rate, 0);
  const salePcs = order.items.reduce((s, l) => s + l.pcs, 0);
  const samplePcs = order.samples.reduce((s, l) => s + l.pcs, 0);
  const packedAll = [...order.items, ...order.samples].filter((l) => l.packed).length;
  const totalLines = order.items.length + order.samples.length;
  const orderLedger = ledger.filter(
    (entry) => entry.referenceId === order.id || entry.referenceId === order.orderNo
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        <span className="flex flex-wrap items-center gap-2">
          {order.orderNo}
          <Badge tone={statusTone(order.status)} dot>
            {order.status === "packing"
              ? "Packing"
              : order.status === "pending"
                ? "Pending"
                : order.status === "dispatched"
                  ? "Dispatched"
                  : order.status === "hold"
                    ? "On Hold"
                    : "Returned"}
          </Badge>
          {order.invoice ? (
            <Badge tone="emerald">
              <ReceiptText className="h-3 w-3" /> Bill attached
            </Badge>
          ) : (
            <Badge tone="amber">Awaiting bill</Badge>
          )}
        </span>
      }
      subtitle={`${order.party}${order.market ? ` · ${order.market}` : ""} · 360° complete order card`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Created {fmtDateTime(order.createdAt)} · {CHANNEL_LABEL[order.channel] ?? order.channel}
          </span>
          <span className="font-medium text-slate-700">
            Commercial {fmtCurrency(commercial)} · {fmtInt(salePcs + samplePcs)} pcs total
          </span>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="label">Party & origin</p>
            <p className="text-sm font-semibold text-slate-900">{order.party}</p>
            <div className="mt-1.5 space-y-1 text-xs text-slate-600">
              <p className="flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-slate-400" /> Sender: {order.sender}
              </p>
              {order.phone && (
                <p className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400" /> {order.phone}
                </p>
              )}
              {order.market && (
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" /> {order.market}
                </p>
              )}
              {order.address && <p className="leading-snug text-slate-500">{order.address}</p>}
              <p className="font-mono text-[11px] uppercase tracking-wide text-slate-500">
                GSTIN: {order.gstin || "Not provided"}
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="label">Channel & billing</p>
            <p className="text-sm font-semibold text-slate-900">
              {CHANNEL_LABEL[order.channel] ?? order.channel}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Received {relativeTime(order.createdAt)} · {fmtTime(order.createdAt)}
            </p>
            <div className="mt-2">
              {order.invoice ? (
                order.invoice.url ? (
                  <a
                    href={order.invoice.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary min-h-[34px] px-2.5 text-xs"
                  >
                    <FileText className="h-3.5 w-3.5" /> View official PDF bill
                  </a>
                ) : (
                  <p className="flex items-center gap-1.5 text-xs text-slate-500">
                    <FileText className="h-3.5 w-3.5 text-slate-400" />
                    {order.invoice.fileName} (caption record, file not stored)
                  </p>
                )
              ) : (
                <p className="text-xs text-amber-700">Shahida Aapa has not posted the bill yet.</p>
              )}
            </div>
            {order.externalId && (
              <p className="mt-2 text-[11px] text-slate-500">External ID: {order.externalId}</p>
            )}
          </div>
        </div>

        {order.notes && (
          <Banner tone="slate" title="Order notes">
            {order.notes}
          </Banner>
        )}
        {order.sampleSource && (
          <Banner tone="violet" title="Free samples linked from marketing">
            {order.sampleSource} appended promotional samples to this carton.
          </Banner>
        )}

        <div className="overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Commercial sale items</th>
                <th className="th text-right">Qty</th>
                <th className="th text-right">Pcs</th>
                <th className="th text-right">Rate</th>
                <th className="th text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {order.items.length === 0 && (
                <tr>
                  <td className="td text-slate-500" colSpan={5}>
                    No commercial lines — free-sample carton only.
                  </td>
                </tr>
              )}
              {order.items.map((line) => (
                <tr key={line.id}>
                  <td className="td">
                    <p className="text-[13px] font-medium leading-snug text-slate-800">
                      {line.productName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {line.unit === "boxes"
                        ? `1 box = ${line.multiplier} pcs`
                        : line.unit === "dzn"
                          ? "1 dzn = 12 pcs"
                          : "Raw units"}
                      {line.packed ? ` · packed by ${line.packedBy}` : " · unchecked"}
                    </p>
                  </td>
                  <td className="td text-right tabular">{fmtInt(line.qty)}</td>
                  <td className="td text-right tabular">{fmtInt(line.pcs)}</td>
                  <td className="td text-right tabular">{fmtCurrency(line.rate)}</td>
                  <td className="td text-right font-medium tabular">
                    {fmtCurrency(line.pcs * line.rate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="overflow-hidden rounded-lg border border-violet-200 bg-violet-50/30">
          <div className="flex items-center justify-between gap-2 border-b border-violet-200 bg-violet-50 px-4 py-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-violet-800">
              <Gift className="h-3.5 w-3.5" /> Free sample items (unbilled)
            </p>
            <span className="text-[11px] font-semibold text-violet-700">{fmtInt(samplePcs)} pcs</span>
          </div>
          <table className="w-full">
            <tbody className="divide-y divide-violet-100">
              {order.samples.length === 0 && (
                <tr>
                  <td className="td text-slate-500">No free samples on this order.</td>
                </tr>
              )}
              {order.samples.map((line) => (
                <tr key={line.id}>
                  <td className="td">
                    <p className="text-[13px] font-medium leading-snug text-slate-800">
                      {line.productName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {line.source === "LINKED" ? "Linked from marketing team" : "Promotional sample"}
                      {line.packed ? ` · packed by ${line.packedBy}` : " · unchecked"}
                    </p>
                  </td>
                  <td className="td text-right tabular">{fmtInt(line.qty)} {line.unit}</td>
                  <td className="td text-right font-medium tabular">{fmtInt(line.pcs)} pcs</td>
                  <td className="td text-right text-[11px] font-semibold text-violet-700">FREE</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="label flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-slate-400" /> Operator fulfillment trail
            </p>
            {order.dispatch ? (
              <div className="space-y-1 text-xs text-slate-600">
                <p>
                  <span className="font-semibold text-slate-900">{order.dispatch.by}</span> packed &
                  dispatched {fmtDateTime(order.dispatch.at)}
                </p>
                <p className="flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5 text-slate-400" /> {order.dispatch.carrier} tempo
                </p>
                <p className="text-[11px] text-slate-500">
                  {packedAll}/{totalLines} lines verified before gate release
                </p>
              </div>
            ) : (
              <div className="space-y-1 text-xs text-slate-600">
                <p>
                  Checklist {packedAll}/{totalLines} verified
                  {order.lock ? ` · locked by ${order.lock.packer}` : ""}
                </p>
                {order.lock && (
                  <p className="text-[11px] text-amber-700">
                    Lock held since {fmtTime(order.lock.at)}
                  </p>
                )}
                {!order.lock && <p className="text-[11px] text-slate-500">No packer has locked it yet.</p>}
              </div>
            )}
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="label flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5 text-slate-400" /> Ledger deduction trail
            </p>
            {orderLedger.length === 0 ? (
              <p className="text-xs text-slate-500">
                No stock movement yet — deductions are written at dispatch.
              </p>
            ) : (
              <ul className="max-h-40 space-y-1.5 overflow-y-auto text-[11px] text-slate-600">
                {orderLedger.map((entry) => (
                  <li key={entry.id} className="flex items-start justify-between gap-2">
                    <span className="min-w-0 leading-snug">
                      {MOVEMENT_LABEL[entry.movementType]} · {entry.productName}
                    </span>
                    <span className="whitespace-nowrap font-semibold tabular text-rose-600">
                      {entry.quantity > 0 ? "+" : ""}
                      {fmtInt(entry.quantity)} → {fmtInt(entry.balanceAfter)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {order.dispatch?.waMessage && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-emerald-800">
              <MessageSquare className="h-3.5 w-3.5" /> WhatsApp dispatch confirmation
            </p>
            <p className="text-xs leading-relaxed text-emerald-900">{order.dispatch.waMessage}</p>
          </div>
        )}

        <Banner tone="slate" title="Immutable double-entry guarantee">
          Every movement stores balance_before + quantity = balance_after. Ledger rows can never be
          edited or deleted — corrections are posted as new AUDIT_CORRECTION entries.
        </Banner>
      </div>
    </Modal>
  );
}
