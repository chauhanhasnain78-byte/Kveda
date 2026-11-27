export function fmtInt(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0
  );
}

export function fmtCurrency(n: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(iso);
}

export const CHANNEL_LABEL: Record<string, string> = {
  WHATSAPP_1: "WhatsApp · KAP Order & Dispatch",
  WHATSAPP_2: "WhatsApp · K-Veda Marketing",
  SHOPIFY: "khojati.in · Shopify",
  WOOCOMMERCE: "kveda.in · WooCommerce",
  AMAZON: "Amazon India · SP-API",
  MANUAL: "Manual Entry",
};

export const CHANNEL_SHORT: Record<string, string> = {
  WHATSAPP_1: "WA Dispatch",
  WHATSAPP_2: "WA Marketing",
  SHOPIFY: "khojati.in",
  WOOCOMMERCE: "kveda.in",
  AMAZON: "Amazon",
  MANUAL: "Manual",
};

export const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  packing: "Packing",
  dispatched: "Dispatched",
  hold: "On Hold",
  returned: "Returned",
};

export const MOVEMENT_LABEL: Record<string, string> = {
  SALE_DISPATCH: "Sale Dispatch",
  SAMPLE_DISPATCH: "Sample Dispatch",
  FACTORY_INWARD: "Factory Inward",
  AUDIT_CORRECTION: "Opening / Audit",
  RETURN_RESTOCK: "Return Restock",
  DAMAGE_WRITE_OFF: "Damage Write-off",
};

export function fmtQty(qty: number, unit: string): string {
  const label =
    unit === "pcs" ? "pcs" : unit === "dzn" ? "dzn" : unit === "boxes" ? "boxes" : unit;
  return `${fmtInt(qty)} ${label}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}
