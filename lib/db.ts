import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { PRODUCTS, getProduct } from "./products";
import { ensureSchema, getStore, hasPostgres, mutateSnapshot, seedIfEmpty } from "./pg-store";
import { getObject, hasBlobStore, putObject } from "./blob";
import type {
  Channel,
  ChannelStat,
  ClientState,
  DispatchInfo,
  EventRecord,
  LedgerAccount,
  LedgerEntry,
  LineInput,
  MarketName,
  MarketReturnStat,
  Metrics,
  MovementType,
  Order,
  OrderInput,
  OrderLine,
  OrderStatus,
  ProductView,
  ReturnCondition,
  ReturnReason,
  ReturnRecord,
  UnitInput,
} from "./types";
import { MARKETS, RETURN_REASONS } from "./types";

export const PACKERS = ["Adil", "Faizan", "Hasnain"];
const LOCK_TTL_MS = 30 * 60 * 1000;
const DATA_DIR = path.join(process.cwd(), ".data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

interface StockRecord {
  stock: number;
  quarantine: number;
  batch: string | null;
}

interface ChallanRecord {
  id: string;
  at: string;
  productId: string;
  qty: number;
  pcs: number;
  batch: string;
  photoUrl: string;
  actor: string;
}

interface DB {
  version: number;
  stock: Record<string, StockRecord>;
  orders: Order[];
  ledger: LedgerEntry[];
  returns: ReturnRecord[];
  events: EventRecord[];
  challans: ChallanRecord[];
  seq: number;
  seededAt: string;
}

type ErpError = Error & { status?: number; detail?: unknown };

function erpError(message: string, status = 400, detail?: unknown): ErpError {
  const err: ErpError = new Error(message);
  err.status = status;
  if (detail !== undefined) err.detail = detail;
  return err;
}

const g = globalThis as typeof globalThis & { __khojatiDb?: DB };

function nowIso(): string {
  return new Date().toISOString();
}

function emptyDb(): DB {
  const stock: Record<string, StockRecord> = {};
  for (const p of PRODUCTS) {
    stock[p.id] = { stock: 0, quarantine: 0, batch: null };
  }
  return {
    version: 1,
    stock,
    orders: [],
    ledger: [],
    returns: [],
    events: [],
    challans: [],
    seq: 1000,
    seededAt: nowIso(),
  };
}

let storageWarningLogged = false;

/**
 * Writes the store to disk. Serverless hosts (Vercel, Netlify) mount the
 * deployment read-only, so a write there is expected to fail: we keep serving
 * from memory instead of crashing every API route with a 500.
 */
function persist(db: DB): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    if (storageWarningLogged) return;
    storageWarningLogged = true;
    const code = (err as NodeJS.ErrnoException)?.code ?? "unknown";
    console.warn(
      `[khojati-db] Cannot write ${DB_FILE} (${code}). Running on in-memory state: ` +
        "changes are lost when this server instance recycles. Deploy on a host with a " +
        "persistent disk, or connect a hosted database, for durable records."
    );
  }
}

function normalize(db: DB): DB {
  for (const p of PRODUCTS) {
    if (!db.stock[p.id]) db.stock[p.id] = { stock: 0, quarantine: 0, batch: null };
  }
  db.orders ??= [];
  db.ledger ??= [];
  db.returns ??= [];
  db.events ??= [];
  db.challans ??= [];
  return db;
}

function seedStock(db: DB, name: string, reorderLevel: number): number {
  const h = parseInt(createHash("sha1").update(`stock:${name}`).digest("hex").slice(0, 4), 16);
  const isLow = h % 8 === 0;
  if (isLow) return h % Math.max(1, Math.floor(reorderLevel / 2));
  return 60 + (h % 235);
}

function recordMovement(
  db: DB,
  productId: string,
  quantity: number,
  movementType: MovementType,
  referenceId: string,
  referenceLabel: string,
  actor: string,
  note: string,
  account: LedgerAccount = "SELLABLE"
): LedgerEntry {
  const product = getProduct(productId);
  if (!product) throw erpError(`Unknown product reference: ${productId}`, 404);
  const rec = db.stock[productId];
  if (!rec) throw erpError(`No stock record for ${product.name}`, 404);

  if (account === "SELLABLE") {
    if (rec.stock + quantity < 0) {
      throw erpError(
        `Insufficient warehouse stock for ${product.name}. Available: ${rec.stock} pcs, required: ${Math.abs(
          quantity
        )} pcs.`,
        409
      );
    }
  }

  const balanceBefore = account === "SELLABLE" ? rec.stock : rec.quarantine;
  const balanceAfter = balanceBefore + quantity;
  if (balanceAfter < 0) {
    throw erpError(`Ledger balance cannot go negative for ${product.name}.`, 409);
  }
  if (account === "SELLABLE") rec.stock = balanceAfter;
  else rec.quarantine = balanceAfter;

  const entry: LedgerEntry = {
    id: randomUUID(),
    timestamp: nowIso(),
    productId,
    productName: product.name,
    movementType,
    quantity,
    account,
    balanceBefore,
    balanceAfter,
    referenceId,
    referenceLabel,
    actor,
    note,
  };
  db.ledger.push(entry);
  return entry;
}

function logEvent(
  db: DB,
  type: string,
  message: string,
  actor: string,
  orderId?: string
): EventRecord {
  const event: EventRecord = {
    id: randomUUID(),
    timestamp: nowIso(),
    type,
    message,
    actor,
    ...(orderId ? { orderId } : {}),
  };
  db.events.push(event);
  if (db.events.length > 500) db.events = db.events.slice(-500);
  return event;
}

function resolveLine(db: DB, input: LineInput, isSample: boolean): OrderLine {
  const product = getProduct(input.productId);
  if (!product) throw erpError(`Product not found: ${input.productId}`, 422);
  const qty = Number(input.qty);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw erpError(`Invalid quantity for ${product.name}.`, 422);
  }
  const unit: UnitInput = input.unit === "dzn" || input.unit === "boxes" ? input.unit : "pcs";
  const multiplier = unit === "dzn" ? 12 : unit === "boxes" ? product.boxPackQuantity : 1;
  const pcs = Math.round(qty * multiplier);
  return {
    id: randomUUID(),
    productId: product.id,
    productName: product.name,
    qty,
    unit,
    multiplier,
    pcs,
    rate: isSample ? 0 : Number(input.rate ?? product.wholesalePrice),
    packed: false,
    isSample,
    source: "MANUAL",
  };
}

export function createOrder(db: DB, input: OrderInput): Order {
  if (!input.party || !input.party.trim()) throw erpError("Party / customer name is required.", 422);
  const items = (input.items ?? []).map((i) => resolveLine(db, i, false));
  const samples = (input.samples ?? []).map((i) => resolveLine(db, i, true));
  if (items.length === 0 && samples.length === 0) {
    throw erpError("An order needs at least one commercial line or one free-sample line.", 422);
  }
  db.seq += 1;
  const order: Order = {
    id: randomUUID(),
    orderNo: `KHO-${db.seq}`,
    channel: input.channel,
    sender: input.sender?.trim() || "Office",
    party: input.party.trim(),
    market: input.market ?? null,
    phone: input.phone?.trim() || "",
    gstin: input.gstin?.trim() || "",
    address: input.address?.trim() || "",
    notes: input.notes?.trim() || "",
    createdAt: nowIso(),
    status: "pending",
    items,
    samples,
    lock: null,
    invoice: null,
    dispatch: null,
    externalId: input.externalId?.trim() || null,
    rawText: input.rawText ?? "",
    sampleSource: input.sampleSource ?? null,
  };
  db.orders.unshift(order);
  logEvent(
    db,
    "ORDER_CREATED",
    `${order.orderNo} created for ${order.party}${order.market ? ` (${order.market})` : ""} via ${order.channel}.`,
    input.sender || "System",
    order.id
  );
  return order;
}

function findOrder(db: DB, id: string): Order {
  const order = db.orders.find((o) => o.id === id || o.orderNo === id);
  if (!order) throw erpError("Order not found.", 404);
  return order;
}

function activeLock(order: Order): boolean {
  if (!order.lock) return false;
  return Date.now() - new Date(order.lock.at).getTime() < LOCK_TTL_MS;
}

export function lockOrder(db: DB, id: string, packer: string): Order {
  const order = findOrder(db, id);
  if (order.status === "dispatched") throw erpError("This order has already been dispatched.", 409);
  if (activeLock(order) && order.lock!.packer !== packer) {
    throw erpError(
      `${order.lock!.packer} is currently packing this order (Locked). Please pick another order.`,
      409,
      { lock: order.lock }
    );
  }
  order.lock = { packer, at: nowIso() };
  if (order.status === "pending") order.status = "packing";
  logEvent(db, "LOCK_ACQUIRED", `${packer} started packing ${order.orderNo} — ${order.party}.`, packer, order.id);
  return order;
}

export function releaseLock(db: DB, id: string, packer: string): Order {
  const order = findOrder(db, id);
  if (order.lock && order.lock.packer !== packer) {
    throw erpError(`${order.lock.packer} holds this packing lock.`, 409);
  }
  order.lock = null;
  if (order.status === "packing") order.status = "pending";
  logEvent(db, "LOCK_RELEASED", `${packer} released packing lock on ${order.orderNo}.`, packer, order.id);
  return order;
}

export function toggleLine(
  db: DB,
  id: string,
  lineId: string,
  packed: boolean,
  packer: string,
  via: "scan" | "tap"
): Order {
  const order = findOrder(db, id);
  if (order.status === "dispatched") throw erpError("Order already dispatched.", 409);
  if (order.lock && activeLock(order) && order.lock.packer !== packer) {
    throw erpError(`${order.lock.packer} is currently packing this order (Locked).`, 409);
  }
  const line = [...order.items, ...order.samples].find((l) => l.id === lineId);
  if (!line) throw erpError("Checklist line not found.", 404);
  line.packed = packed;
  if (packed) {
    line.packedBy = packer;
    line.packedAt = nowIso();
    logEvent(
      db,
      via === "scan" ? "BARCODE_VERIFIED" : "ITEM_PACKED",
      `${packer} ${via === "scan" ? "scanned & verified" : "checked off"} ${line.pcs} pcs · ${line.productName} (${order.orderNo}).`,
      packer,
      order.id
    );
  } else {
    line.packedBy = undefined;
    line.packedAt = undefined;
  }
  return order;
}

function shortName(name: string): string {
  return name.length > 46 ? `${name.slice(0, 44)}…` : name;
}

function buildDispatchMessage(order: Order, carrier: string): string {
  const commercial = order.items.map((l) => `${l.qty} ${l.unit} ${shortName(l.productName)}`);
  const samples = order.samples.length
    ? ` (+ ${order.samples.reduce((s, l) => s + l.pcs, 0)} free samples)`
    : "";
  const summary = commercial.length ? commercial.join(", ") : `${order.samples.length} sample lines`;
  return `✅ ${order.party}${order.market ? ` (${order.market})` : ""} Dispatched! ${summary}${samples} taken by ${carrier} tempo.`;
}

export function dispatchOrder(
  db: DB,
  id: string,
  actor: string,
  carrier = "Aarif"
): { order: Order; ledgerIds: string[] } {
  const order = findOrder(db, id);
  if (order.status === "dispatched") throw erpError("Order is already dispatched.", 409);
  if (!actor) throw erpError("Packer name is required to dispatch.", 422);
  const lines = [...order.items, ...order.samples];
  const pending = lines.filter((l) => !l.packed);
  if (pending.length > 0) {
    throw erpError(
      `Verification incomplete: ${pending.length} line(s) still unchecked. Every box must be verified before dispatch.`,
      409
    );
  }

  const ledgerIds: string[] = [];
  for (const line of lines) {
    const entry = recordMovement(
      db,
      line.productId,
      -line.pcs,
      line.isSample ? "SAMPLE_DISPATCH" : "SALE_DISPATCH",
      order.id,
      `${order.orderNo} · ${order.party}`,
      actor,
      `${line.isSample ? "Free sample" : "Sale"} dispatch, ${order.market ?? "Direct"}`,
      "SELLABLE"
    );
    ledgerIds.push(entry.id);
  }

  const waMessage = buildDispatchMessage(order, carrier);
  const dispatch: DispatchInfo = {
    by: actor,
    at: nowIso(),
    carrier,
    ledgerIds,
    waMessage,
  };
  order.dispatch = dispatch;
  order.status = "dispatched";
  order.lock = null;
  logEvent(
    db,
    "DISPATCH",
    `${order.orderNo} · ${order.party} dispatched by ${actor} (${carrier} tempo) — ${lines.reduce(
      (s, l) => s + l.pcs,
      0
    )} pcs deducted from live stock.`,
    actor,
    order.id
  );
  return { order, ledgerIds };
}

export function setHold(db: DB, id: string, hold: boolean, actor: string): Order {
  const order = findOrder(db, id);
  if (order.status === "dispatched") throw erpError("Dispatched orders cannot be held.", 409);
  order.status = hold ? "hold" : "pending";
  order.lock = null;
  logEvent(
    db,
    hold ? "ORDER_HOLD" : "ORDER_RESUMED",
    `${order.orderNo} ${hold ? "placed on hold" : "resumed"} by ${actor}.`,
    actor,
    order.id
  );
  return order;
}

function marketFromText(text: string): MarketName | null {
  const t = text.toLowerCase();
  if (t.includes("crawford")) return "Crawford Market";
  if (t.includes("mazgaon") || t.includes("mazagon")) return "Mazgaon";
  if (t.includes("bhiwandi")) return "Bhiwandi";
  if (t.includes("malegaon")) return "Malegaon";
  if (t.includes("rto") || t.includes("courier") || t.includes("delhivery") || t.includes("bluedart"))
    return "Courier RTO";
  return null;
}

function partyScore(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !["THE", "AND", "STORE", "STORES", "SHOP"].includes(w));
  const ta = new Set(norm(a));
  const tb = new Set(norm(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hit = 0;
  ta.forEach((w) => {
    if (tb.has(w)) hit += 1;
  });
  return hit / Math.max(ta.size, tb.size);
}

async function storeUpload(
  fileName: string,
  dataUrl?: string | null
): Promise<{ url: string; fileName: string } | null> {
  if (!dataUrl || !dataUrl.startsWith("data:")) return null;
  const match = /^data:([\w./+-]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) return null;
  const mime = match[1];
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.byteLength > 8 * 1024 * 1024) throw erpError("File exceeds the 8 MB limit.", 413);
  const ext =
    mime.includes("pdf")
      ? "pdf"
      : mime.includes("png")
        ? "png"
        : mime.includes("webp")
          ? "webp"
          : "jpg";
  const safe = (fileName || "document")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
  const stored = `${Date.now()}-${safe || "document"}.${ext}`;
  if (hasBlobStore()) {
    await putObject(stored, buffer, mime);
  } else {
    try {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, stored), buffer);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code ?? "unknown";
      throw erpError(
        `File storage is not writable on this host (${code}). Connect object storage to keep challan photos.`,
        503
      );
    }
  }
  return { url: `/api/files/${encodeURIComponent(stored)}`, fileName: fileName || stored };
}

/** Engine D — PDF invoice auto-linker. Attaches to an order, or auto-matches by party in the caption. */
export async function attachInvoice(
  db: DB,
  params: {
    orderId?: string | null;
    caption?: string;
    fileName?: string;
    dataUrl?: string | null;
    sender?: string;
  }
): Promise<{ order: Order; autoMatched: boolean }> {
  const { orderId, caption = "", fileName = "invoice.pdf", sender = "Shahida Aapa" } = params;
  let order: Order | undefined;
  let autoMatched = false;

  if (orderId) {
    order = findOrder(db, orderId);
  } else {
    const candidates = db.orders.filter((o) => o.status !== "dispatched" && !o.invoice);
    const scored = candidates
      .map((o) => ({ o, score: partyScore(o.party, caption) }))
      .sort((a, b) => b.score - a.score);
    if (scored.length > 0 && scored[0].score >= 0.34) {
      order = scored[0].o;
      autoMatched = true;
    }
  }
  if (!order) {
    throw erpError(
      "No active order matched this invoice caption. Open the order and attach the bill manually.",
      404
    );
  }
  if (order.status === "dispatched") {
    throw erpError("Cannot attach a bill to an already dispatched order.", 409);
  }

  const stored = await storeUpload(fileName, params.dataUrl);
  order.invoice = {
    fileName: stored?.fileName || fileName,
    url: stored?.url || "",
    at: nowIso(),
    source: "WHATSAPP",
  };
  logEvent(
    db,
    "INVOICE_LINKED",
    `🧾 Official bill ${fileName} linked to ${order.orderNo} · ${order.party}${autoMatched ? " (auto-matched from caption)" : ""}.`,
    sender,
    order.id
  );
  return { order, autoMatched };
}

export async function addInward(
  db: DB,
  params: {
    productId: string;
    qty: number;
    unit: UnitInput;
    batch: string;
    challanPhoto?: string | null;
    actor: string;
    note?: string;
  }
): Promise<{ entry: LedgerEntry; product: string; pcs: number }> {
  const product = getProduct(params.productId);
  if (!product) throw erpError("Select a valid product from the catalog.", 422);
  const qty = Number(params.qty);
  if (!Number.isFinite(qty) || qty <= 0) throw erpError("Received quantity must be greater than zero.", 422);
  if (!params.batch || !params.batch.trim()) throw erpError("Batch number is required.", 422);
  if (!params.challanPhoto) {
    throw erpError("Delivery challan photo is mandatory — it is the audit proof against factory discrepancies.", 422);
  }
  const multiplier =
    params.unit === "dzn" ? 12 : params.unit === "boxes" ? product.boxPackQuantity : 1;
  const pcs = Math.round(qty * multiplier);
  const stored = await storeUpload(`challan-${product.name}-${params.batch}.jpg`, params.challanPhoto);
  if (!stored) throw erpError("Delivery challan photo could not be stored.", 422);

  const entry = recordMovement(
    db,
    product.id,
    pcs,
    "FACTORY_INWARD",
    `GRN-${Date.now().toString().slice(-6)}`,
    `Batch ${params.batch.trim()}`,
    params.actor || "Inward Desk",
    `Factory inward ${qty} ${params.unit} = ${pcs} pcs · challan ${stored.fileName}`,
    "SELLABLE"
  );
  db.stock[product.id].batch = params.batch.trim();
  db.challans.unshift({
    id: entry.id,
    at: entry.timestamp,
    productId: product.id,
    qty,
    pcs,
    batch: params.batch.trim(),
    photoUrl: stored.url,
    actor: params.actor,
  });
  logEvent(
    db,
    "FACTORY_INWARD",
    `📦 +${pcs} pcs ${product.name} received (batch ${params.batch.trim()}) by ${params.actor}.`,
    params.actor
  );
  return { entry, product: product.name, pcs };
}

export function addReturn(
  db: DB,
  params: {
    party: string;
    market: MarketName;
    reason: ReturnReason;
    productId: string;
    batch: string;
    condition: ReturnCondition;
    qty: number;
    actor: string;
    notes?: string;
  }
): ReturnRecord {
  const product = getProduct(params.productId);
  if (!product) throw erpError("Select the returned product.", 422);
  if (!params.party?.trim()) throw erpError("Party name is required for a return.", 422);
  if (!MARKETS.includes(params.market)) throw erpError("Select a valid market / region.", 422);
  if (!RETURN_REASONS.includes(params.reason)) throw erpError("Select a valid rejection reason.", 422);
  const qty = Math.round(Number(params.qty));
  if (!Number.isFinite(qty) || qty <= 0) throw erpError("Return quantity must be greater than zero.", 422);
  if (!params.batch?.trim()) throw erpError("Batch number is required for traceability.", 422);

  const restockable = params.condition === "RESTOCKABLE";
  const reference = `RET-${Date.now().toString().slice(-6)}`;
  const entry = restockable
    ? recordMovement(
        db,
        product.id,
        qty,
        "RETURN_RESTOCK",
        reference,
        `${params.party} · ${params.market}`,
        params.actor,
        `Restockable return (${params.reason}), batch ${params.batch}`,
        "SELLABLE"
      )
    : recordMovement(
        db,
        product.id,
        qty,
        "DAMAGE_WRITE_OFF",
        reference,
        `${params.party} · ${params.market}`,
        params.actor,
        `Damaged return quarantined (${params.reason}), batch ${params.batch} — sellable stock untouched`,
        "QUARANTINE"
      );

  const record: ReturnRecord = {
    id: randomUUID(),
    timestamp: nowIso(),
    party: params.party.trim(),
    market: params.market,
    reason: params.reason,
    productId: product.id,
    productName: product.name,
    batch: params.batch.trim(),
    condition: params.condition,
    qty,
    value: qty * product.wholesalePrice,
    actor: params.actor,
    notes: params.notes?.trim() || "",
    ledgerId: entry.id,
  };
  db.returns.unshift(record);
  logEvent(
    db,
    restockable ? "RETURN_RESTOCK" : "RETURN_DAMAGE",
    `${restockable ? "↩️ Restocked" : "🛑 Quarantined"} ${qty} pcs ${product.name} from ${params.party} (${params.market}) — ${params.reason}.`,
    params.actor
  );
  return record;
}

/** Engine C — cross-group free-sample auto-linker. */
export function linkSamples(
  db: DB,
  params: {
    party: string;
    samples: LineInput[];
    actor: string;
    notes?: string;
    market?: MarketName | null;
    phone?: string;
  }
): { order: Order; linked: boolean } {
  if (!params.party?.trim()) throw erpError("Party name is required to link free samples.", 422);
  if (!params.samples?.length) throw erpError("Add at least one sample line.", 422);

  const candidates = db.orders
    .filter((o) => o.status === "pending" || o.status === "packing")
    .map((o) => ({ o, score: partyScore(o.party, params.party) }))
    .sort((a, b) => b.score - a.score);
  const target = candidates[0]?.score >= 0.5 ? candidates[0].o : null;

  if (target) {
    const lines = params.samples.map((s) => ({
      ...resolveLine(db, { ...s, rate: 0 }, true),
      source: "LINKED" as const,
    }));
    target.samples.push(...lines);
    target.sampleSource = "K-Veda Marketing team";
    logEvent(
      db,
      "SAMPLE_LINKED",
      `🔔 New Free Sample linked from Marketing Team to ${target.orderNo} · ${target.party} (${lines.reduce(
        (s, l) => s + l.pcs,
        0
      )} pcs).`,
      params.actor,
      target.id
    );
    return { order: target, linked: true };
  }

  const order = createOrderInternal(db, {
    channel: "WHATSAPP_2",
    sender: params.actor,
    party: params.party,
    market: params.market ?? null,
    phone: params.phone ?? "",
    notes: params.notes ?? "Free samples requested by K-Veda Marketing team — no active commercial order found.",
    items: [],
    samples: params.samples,
    sampleSource: "K-Veda Marketing team",
  });
  logEvent(
    db,
    "SAMPLE_ORDER_CREATED",
    `🎁 Standalone free-sample card ${order.orderNo} created for ${order.party} (commercial order already dispatched or absent).`,
    params.actor,
    order.id
  );
  return { order, linked: false };
}

// internal alias so linkSamples can create without logging duplicate creation twice
function createOrderInternal(db: DB, input: OrderInput): Order {
  return createOrder(db, input);
}

export function detectMarket(text: string): MarketName | null {
  return marketFromText(text);
}

// ---------------------------------------------------------------------------
// Derived views
// ---------------------------------------------------------------------------

function reservedFor(order: Order): Map<string, number> {
  const map = new Map<string, number>();
  if (order.status === "pending" || order.status === "packing") {
    for (const line of [...order.items, ...order.samples]) {
      map.set(line.productId, (map.get(line.productId) ?? 0) + line.pcs);
    }
  }
  return map;
}

export function productViews(db: DB): ProductView[] {
  const reserved = new Map<string, number>();
  for (const order of db.orders) {
    reservedFor(order).forEach((pcs, pid) => {
      reserved.set(pid, (reserved.get(pid) ?? 0) + pcs);
    });
  }
  return PRODUCTS.map((p) => {
    const rec = db.stock[p.id] ?? { stock: 0, quarantine: 0, batch: null };
    const res = reserved.get(p.id) ?? 0;
    return {
      ...p,
      stock: rec.stock,
      quarantine: rec.quarantine,
      reserved: res,
      available: Math.max(0, rec.stock - res),
      status: rec.stock <= p.reorderLevel ? "reorder" : "in_stock",
      batch: rec.batch,
    };
  });
}

function isToday(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  const n = new Date();
  return (
    d.getDate() === n.getDate() &&
    d.getMonth() === n.getMonth() &&
    d.getFullYear() === n.getFullYear()
  );
}

function metrics(db: DB, products: ProductView[]): Metrics {
  const orders = db.orders;
  const dispatchedToday = orders.filter((o) => o.status === "dispatched" && isToday(o.dispatch?.at));
  const totalStockUnits = products.reduce((s, p) => s + p.stock, 0);
  const quarantineUnits = products.reduce((s, p) => s + p.quarantine, 0);
  const wholesaleValuation = products.reduce((s, p) => s + p.stock * p.wholesalePrice, 0);

  const channelIds: Channel[] = [
    "WHATSAPP_1",
    "WHATSAPP_2",
    "SHOPIFY",
    "WOOCOMMERCE",
    "AMAZON",
    "MANUAL",
  ];
  const channelStats: ChannelStat[] = channelIds.map((channel) => {
    const mine = orders.filter((o) => o.channel === channel);
    const todayDispatched = mine.filter((o) => o.status === "dispatched" && isToday(o.dispatch?.at));
    return {
      channel,
      pending: mine.filter((o) => o.status === "pending").length,
      packing: mine.filter((o) => o.status === "packing").length,
      dispatchedToday: todayDispatched.length,
      ordersToday: mine.filter((o) => isToday(o.createdAt)).length,
      salesValueToday: todayDispatched.reduce(
        (s, o) => s + o.items.reduce((x, l) => x + l.pcs * l.rate, 0),
        0
      ),
    };
  });

  const returnStats: MarketReturnStat[] = MARKETS.map((market) => {
    const mine = db.returns.filter((r) => r.market === market);
    const dispatchedOrders = orders.filter(
      (o) => o.status === "dispatched" && o.market === market
    ).length;
    const returns = mine.length;
    return {
      market,
      returns,
      units: mine.reduce((s, r) => s + r.qty, 0),
      damagedUnits: mine.filter((r) => r.condition === "DAMAGED").reduce((s, r) => s + r.qty, 0),
      restockedUnits: mine.filter((r) => r.condition === "RESTOCKABLE").reduce((s, r) => s + r.qty, 0),
      value: mine.reduce((s, r) => s + r.value, 0),
      dispatchedOrders,
      rejectionRate:
        dispatchedOrders + returns === 0
          ? 0
          : Math.round((returns / (dispatchedOrders + returns)) * 1000) / 10,
    };
  });

  return {
    totalStockUnits,
    quarantineUnits,
    reorderCount: products.filter((p) => p.status === "reorder").length,
    dispatchedTodayOrders: dispatchedToday.length,
    dispatchedTodayUnits: dispatchedToday.reduce(
      (s, o) => s + [...o.items, ...o.samples].reduce((x, l) => x + l.pcs, 0),
      0
    ),
    wholesaleValuation,
    activeOrders: orders.filter((o) => o.status === "pending" || o.status === "packing").length,
    awaitingBill: orders.filter(
      (o) => (o.status === "pending" || o.status === "packing") && !o.invoice
    ).length,
    returnStats,
    channelStats,
    totalReturns: db.returns.length,
    totalReturnUnits: db.returns.reduce((s, r) => s + r.qty, 0),
    totalReturnValue: db.returns.reduce((s, r) => s + r.value, 0),
  };
}

export function getClientState(db: DB): ClientState {
  const products = productViews(db);
  return {
    products,
    orders: [...db.orders].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    ),
    ledger: [...db.ledger].slice(-700).reverse(),
    returns: db.returns,
    events: db.events.slice(-120).reverse(),
    metrics: metrics(db, products),
    generatedAt: nowIso(),
    packers: PACKERS,
  };
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

function seed(db: DB): void {
  db.seededAt = nowIso();
  for (const p of PRODUCTS) {
    const opening = seedStock(db, p.name, p.reorderLevel);
    if (opening > 0) {
      recordMovement(
        db,
        p.id,
        opening,
        "AUDIT_CORRECTION",
        "OPENING",
        "Opening balance",
        "System",
        "Physical opening stock verified at warehouse cut-over",
        "SELLABLE"
      );
    }
  }

  const byName = (needle: string) => {
    const hit = PRODUCTS.find((p) => p.name.toLowerCase().includes(needle.toLowerCase()));
    if (!hit) throw new Error(`Seed product not found: ${needle}`);
    return hit.id;
  };

  const h = (hours: number, minutes = 0) =>
    new Date(Date.now() - hours * 3600_000 - minutes * 60_000).toISOString();

  const o1 = createOrder(db, {
    channel: "WHATSAPP_1",
    sender: "Shakir Sir",
    party: "HAKIMI STORES",
    market: "Crawford Market",
    phone: "9820123456",
    gstin: "27AABCK1234F1Z5",
    address: "Shop 14, Abdul Rehman Street, Crawford Market, Mumbai 400001",
    notes: "Send by Aarif tempo before 4 PM.",
    items: [
      { productId: byName("Sharbat Roohani"), qty: 4, unit: "boxes" },
      { productId: byName("KHOJATI SADA SURMA 5 gm"), qty: 90, unit: "dzn", rate: 34 },
    ],
    samples: [
      { productId: byName("COLORGLO HERBAL KAJAL BROWN"), qty: 12, unit: "pcs" },
      { productId: byName("Handmade Turmeric Glow"), qty: 6, unit: "pcs" },
    ],
    rawText:
      "HAKIMI STORES Crawford Market 9820123456\n4 boxes Roohani Sharbat\n90 dzn Sada Surma @34\nFree Sample: 12 pcs Colorglo Kajal Brown, 6 handmade turmeric soap",
  });
  o1.createdAt = h(3, 10);

  const o2 = createOrder(db, {
    channel: "WHATSAPP_1",
    sender: "Shahida Aapa",
    party: "MOHD AYAZ KHAN",
    market: "Bhiwandi",
    phone: "9876543210",
    gstin: "27AKHPK9988L1Z2",
    address: "Godown Road, Bhiwandi, Thane 421302",
    notes: "Dealer asked for morning delivery.",
    items: [
      { productId: byName("MUMTAZ COLD KAJAL"), qty: 20, unit: "dzn", rate: 43 },
      { productId: byName("K-VEDA PURE NEEM SOAP"), qty: 10, unit: "dzn", rate: 60 },
      { productId: byName("ZARMAH Herbal Balm"), qty: 4, unit: "dzn", rate: 85 },
    ],
    samples: [{ productId: byName("K-VEDA Pure Kalaunji Soap"), qty: 6, unit: "pcs" }],
    rawText:
      "MOHD AYAZ KHAN Bhiwandi 9876543210\n20 dzn Mumtaz Cold Kajal @43\n10 dzn K-Veda Neem Soap\n4 dzn Zarmah Balm\nSample: 6 neem kalaunji soap",
  });
  o2.createdAt = h(2, 25);

  const o3 = createOrder(db, {
    channel: "SHOPIFY",
    sender: "khojati.in",
    party: "Ritu Mehra",
    market: null,
    phone: "9930011223",
    address: "B-402, Oberoi Springs, Andheri West, Mumbai 400053",
    notes: "Prepaid · Shopify order #10428 · Blue Dart pickup",
    items: [
      { productId: byName("BEETROOT VITAMIN C FACE WASH"), qty: 2, unit: "pcs" },
      { productId: byName("22 Herbs Hair Oil"), qty: 1, unit: "pcs" },
    ],
    samples: [{ productId: byName("NARGIS & BEETROOT FACIAL GEL SCRUB"), qty: 1, unit: "pcs" }],
    externalId: "SHOPIFY-10428",
    rawText: "Shopify webhook orders/create — order #10428",
  });
  o3.createdAt = h(1, 5);

  const o4 = createOrder(db, {
    channel: "WHATSAPP_2",
    sender: "Faizan",
    party: "SAI MEDICAL, DADAR",
    market: "Other",
    phone: "9892233445",
    address: "Dr. Ambedkar Road, Dadar East",
    notes: "Doctor visit samples — no commercial order found in Group 1, standalone card.",
    items: [],
    samples: [
      { productId: byName("K-Veda Pure Rosemary Oil"), qty: 10, unit: "pcs" },
      { productId: byName("SIM SIM MENTO OIL"), qty: 10, unit: "pcs" },
    ],
    sampleSource: "K-Veda Marketing team",
    rawText: "Sample for Sai Medical Dadar: 10 rosemary oil, 10 sim sim mento oil",
  });
  o4.createdAt = h(0, 48);

  const o5 = createOrder(db, {
    channel: "WHATSAPP_1",
    sender: "Shehzad Sir",
    party: "NEW BHARAT TRADERS",
    market: "Mazgaon",
    phone: "9819223344",
    gstin: "27AAFCN4455K1Z8",
    address: "Dockyard Road, Mazgaon, Mumbai 400010",
    notes: "Dispatched this morning by Aarif tempo.",
    items: [
      { productId: byName("KHOJATI SURMA NO.13 BLACK 1 gm"), qty: 24, unit: "dzn", rate: 28 },
      { productId: byName("PERFUME CONCENTRATE AL-HARAM"), qty: 6, unit: "dzn", rate: 60 },
    ],
    samples: [{ productId: byName("KHOJATI NEEM SPECIAL SURMA"), qty: 12, unit: "pcs" }],
    rawText:
      "NEW BHARAT TRADERS Mazgaon\n24 dzn Surma No.13 black @28\n6 dzn Al-Haram perfume\nSample: 12 neem surma",
  });
  o5.createdAt = h(6, 20);

  // Guarantee opening stock can cover the seeded morning dispatch.
  for (const line of [...o5.items, ...o5.samples]) {
    const rec = db.stock[line.productId];
    if (rec.stock < line.pcs + 40) {
      recordMovement(
        db,
        line.productId,
        line.pcs + 60 - rec.stock,
        "AUDIT_CORRECTION",
        "OPENING",
        "Opening balance",
        "System",
        "Opening stock verified at warehouse cut-over",
        "SELLABLE"
      );
    }
  }

  // Dispatch the morning order through the real engine so ledger + balances are consistent.
  const dispatchAt = h(4, 45);
  for (const line of [...o5.items, ...o5.samples]) {
    line.packed = true;
    line.packedBy = "Faizan";
    line.packedAt = dispatchAt;
  }
  const result = dispatchOrder(db, o5.id, "Faizan", "Aarif");
  result.order.dispatch!.at = dispatchAt;
  result.order.invoice = {
    fileName: "NEW-BHARAT-TRADERS-INV-8841.pdf",
    url: "",
    at: h(4, 50),
    source: "WHATSAPP",
  };

  o5.status = "dispatched";

  // Link the sample announcement to the packing order for HAKIMI STORES (Engine C demo).
  linkSamples(db, {
    party: "Hakimi Stores",
    samples: [{ productId: byName("K-Veda Pure Beard"), qty: 3, unit: "pcs" }],
    actor: "Hasnain",
    notes: "Marketing team added beard balm samples for the Hakimi carton.",
  });

  // Opening stock must comfortably cover every seeded active order, otherwise the
  // demo queue would deadlock on a legitimate insufficient-stock guard at dispatch.
  const reservedPcs = new Map<string, number>();
  for (const order of db.orders) {
    if (order.status !== "pending" && order.status !== "packing") continue;
    for (const line of [...order.items, ...order.samples]) {
      reservedPcs.set(line.productId, (reservedPcs.get(line.productId) ?? 0) + line.pcs);
    }
  }
  for (const [pid, pcs] of reservedPcs) {
    const rec = db.stock[pid];
    const target = pcs + Math.max(60, Math.round(pcs * 0.5));
    if (rec && rec.stock < target) {
      recordMovement(
        db,
        pid,
        target - rec.stock,
        "AUDIT_CORRECTION",
        "OPENING",
        "Opening balance",
        "System",
        "Opening stock verified at warehouse cut-over",
        "SELLABLE"
      );
    }
  }

  addReturn(db, {
    productId: byName("KHOJATI SADA SURMA SPECIAL 9 gm"),
    party: "HAKIMI STORES",
    market: "Crawford Market",
    reason: "Transit Damage",
    batch: "BATCH-NOV-26",
    condition: "DAMAGED",
    qty: 18,
    actor: "Adil",
    notes: "Carton crushed in tempo — quarantined for scrap.",
  });

  addReturn(db, {
    productId: byName("MUMTAZ COLD KAJAL"),
    party: "MOHD AYAZ KHAN",
    market: "Bhiwandi",
    reason: "Shop Closed",
    batch: "BATCH-OCT-26",
    condition: "RESTOCKABLE",
    qty: 24,
    actor: "Hasnain",
    notes: "Returned from last week's route, seals intact.",
  });
}

export function getDb(): DB {
  if (g.__khojatiDb) return normalize(g.__khojatiDb);
  let db: DB;
  try {
    if (fs.existsSync(DB_FILE)) {
      db = normalize(JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as DB);
    } else {
      db = emptyDb();
      seed(db);
      persist(db);
    }
  } catch (error) {
    console.error("[khojati] failed to load store, rebuilding seed", error);
    db = emptyDb();
    seed(db);
    persist(db);
  }
  g.__khojatiDb = db;
  return db;
}

export function commit(db: DB): void {
  g.__khojatiDb = db;
  persist(db);
}

/** True when the durable Postgres store is configured. */
export const durableStore = hasPostgres;

function seedSnapshot(): Record<string, unknown> {
  const seeded = emptyDb();
  seed(seeded);
  return seeded as unknown as Record<string, unknown>;
}

/**
 * Loads the newest snapshot into the in-process cache. File mode is a no-op
 * (getDb reads the JSON file itself).
 */
export async function ensureDb(): Promise<DB> {
  if (!hasPostgres()) return getDb();
  const store = await getStore();
  await ensureSchema(store.sql);
  const snapshot = await seedIfEmpty(store.sql, seedSnapshot);
  const db = normalize(snapshot as unknown as DB);
  g.__khojatiDb = db;
  return db;
}

/**
 * Runs a mutation and persists it durably. With Postgres the whole
 * read → mutate → write happens inside one row-locked transaction, so two
 * packers saving at the same moment cannot overwrite each other.
 */
export async function withDb<T>(fn: (db: DB) => T | Promise<T>): Promise<T> {
  if (!hasPostgres()) {
    const db = getDb();
    const result = await fn(db);
    commit(db);
    return result;
  }
  const store = await getStore();
  await ensureSchema(store.sql);
  const out = await mutateSnapshot<{ db: DB; value: T }>(store, seedSnapshot, async (data) => {
    const working = normalize(data as unknown as DB);
    const value = await fn(working);
    return { data: working as unknown as Record<string, unknown>, result: { db: working, value } };
  });
  g.__khojatiDb = out.db;
  return out.value;
}

const UPLOAD_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

/** Reads an uploaded file from object storage, falling back to local disk. */
export async function readUpload(
  name: string
): Promise<{ body: Buffer; contentType: string } | null> {
  const safe = path.basename(name);
  if (hasBlobStore()) {
    try {
      const found = await getObject(safe);
      if (found) return found;
    } catch (error) {
      console.error("[khojati-db] object storage read failed", error);
    }
  }
  const filePath = path.join(UPLOAD_DIR, safe);
  try {
    if (!fs.existsSync(filePath)) return null;
    const ext = path.extname(safe).toLowerCase();
    return {
      body: fs.readFileSync(filePath),
      contentType: UPLOAD_TYPES[ext] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}

export function resetDb(): DB {
  const db = emptyDb();
  seed(db);
  g.__khojatiDb = db;
  persist(db);
  return db;
}

export function listOrders(db: DB): Order[] {
  return [...db.orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function findOrderById(db: DB, id: string): Order | undefined {
  return db.orders.find((o) => o.id === id || o.orderNo === id);
}

export function statusAfterHold(status: OrderStatus): OrderStatus {
  return status === "hold" ? "pending" : status;
}
