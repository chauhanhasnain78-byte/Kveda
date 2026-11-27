export type Channel =
  | "WHATSAPP_1"
  | "WHATSAPP_2"
  | "SHOPIFY"
  | "WOOCOMMERCE"
  | "AMAZON"
  | "MANUAL";

export type OrderStatus = "pending" | "packing" | "dispatched" | "hold" | "returned";

export type MovementType =
  | "SALE_DISPATCH"
  | "SAMPLE_DISPATCH"
  | "FACTORY_INWARD"
  | "AUDIT_CORRECTION"
  | "RETURN_RESTOCK"
  | "DAMAGE_WRITE_OFF";

export type LedgerAccount = "SELLABLE" | "QUARANTINE";

export type MarketName =
  | "Crawford Market"
  | "Mazgaon"
  | "Bhiwandi"
  | "Malegaon"
  | "Courier RTO"
  | "Other";

export const MARKETS: MarketName[] = [
  "Crawford Market",
  "Mazgaon",
  "Bhiwandi",
  "Malegaon",
  "Courier RTO",
  "Other",
];

export type ReturnReason =
  | "Shop Closed"
  | "Customer Refused"
  | "Transit Damage"
  | "Expired/Damaged"
  | "Wrong Product Sent";

export const RETURN_REASONS: ReturnReason[] = [
  "Shop Closed",
  "Customer Refused",
  "Transit Damage",
  "Expired/Damaged",
  "Wrong Product Sent",
];

export type ReturnCondition = "RESTOCKABLE" | "DAMAGED";

export type UnitInput = "pcs" | "dzn" | "boxes";

export interface Product {
  id: string;
  name: string;
  category: string;
  unit: string;
  boxPackQuantity: number;
  barcode: string | null;
  reorderLevel: number;
  wholesalePrice: number;
}

export interface OrderLine {
  id: string;
  productId: string;
  productName: string;
  qty: number;
  unit: UnitInput;
  multiplier: number;
  pcs: number;
  rate: number;
  packed: boolean;
  packedBy?: string;
  packedAt?: string;
  isSample: boolean;
  source: "MANUAL" | "PARSED" | "LINKED";
}

export interface InvoiceRef {
  fileName: string;
  url: string;
  at: string;
  source: "WHATSAPP" | "UPLOAD";
}

export interface DispatchInfo {
  by: string;
  at: string;
  carrier: string;
  ledgerIds: string[];
  waMessage: string;
}

export interface PackLock {
  packer: string;
  at: string;
}

export interface Order {
  id: string;
  orderNo: string;
  channel: Channel;
  sender: string;
  party: string;
  market: MarketName | null;
  phone: string;
  gstin: string;
  address: string;
  notes: string;
  createdAt: string;
  status: OrderStatus;
  items: OrderLine[];
  samples: OrderLine[];
  lock: PackLock | null;
  invoice: InvoiceRef | null;
  dispatch: DispatchInfo | null;
  externalId: string | null;
  rawText: string;
  sampleSource: string | null;
}

export interface LedgerEntry {
  id: string;
  timestamp: string;
  productId: string;
  productName: string;
  movementType: MovementType;
  quantity: number;
  account: LedgerAccount;
  balanceBefore: number;
  balanceAfter: number;
  referenceId: string;
  referenceLabel: string;
  actor: string;
  note: string;
}

export interface ReturnRecord {
  id: string;
  timestamp: string;
  party: string;
  market: MarketName;
  reason: ReturnReason;
  productId: string;
  productName: string;
  batch: string;
  condition: ReturnCondition;
  qty: number;
  value: number;
  actor: string;
  notes: string;
  ledgerId: string;
}

export interface EventRecord {
  id: string;
  timestamp: string;
  type: string;
  message: string;
  actor: string;
  orderId?: string;
}

export interface MarketReturnStat {
  market: MarketName;
  returns: number;
  units: number;
  damagedUnits: number;
  restockedUnits: number;
  value: number;
  dispatchedOrders: number;
  rejectionRate: number;
}

export interface ChannelStat {
  channel: Channel;
  pending: number;
  packing: number;
  dispatchedToday: number;
  ordersToday: number;
  salesValueToday: number;
}

export interface Metrics {
  totalStockUnits: number;
  quarantineUnits: number;
  reorderCount: number;
  dispatchedTodayOrders: number;
  dispatchedTodayUnits: number;
  wholesaleValuation: number;
  activeOrders: number;
  awaitingBill: number;
  returnStats: MarketReturnStat[];
  channelStats: ChannelStat[];
  totalReturns: number;
  totalReturnUnits: number;
  totalReturnValue: number;
}

export interface ProductView extends Product {
  stock: number;
  quarantine: number;
  reserved: number;
  available: number;
  status: "in_stock" | "reorder";
  batch: string | null;
}

export interface ClientState {
  products: ProductView[];
  orders: Order[];
  ledger: LedgerEntry[];
  returns: ReturnRecord[];
  events: EventRecord[];
  metrics: Metrics;
  generatedAt: string;
  packers: string[];
}

export interface ParsedLine {
  raw: string;
  productId: string | null;
  productName: string;
  matchedName: string | null;
  qty: number;
  unit: UnitInput;
  pcs: number;
  rate: number | null;
  confidence: number;
}

export interface ParsedOrder {
  party: string;
  market: MarketName | null;
  phone: string;
  gstin: string;
  address: string;
  notes: string;
  items: ParsedLine[];
  samples: ParsedLine[];
  rawText: string;
}

export interface OrderInput {
  channel: Channel;
  sender?: string;
  party: string;
  market?: MarketName | null;
  phone?: string;
  gstin?: string;
  address?: string;
  notes?: string;
  items: LineInput[];
  samples: LineInput[];
  externalId?: string | null;
  rawText?: string;
  sampleSource?: string | null;
  source?: "MANUAL" | "PARSED" | "LINKED";
}

export interface LineInput {
  productId: string;
  qty: number;
  unit: UnitInput;
  rate?: number | null;
}
