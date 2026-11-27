import { PRODUCTS } from "./products";
import type { MarketName, ParsedLine, ParsedOrder, UnitInput } from "./types";

const MARKET_HINTS: Array<[RegExp, MarketName]> = [
  [/crawford/i, "Crawford Market"],
  [/mazgaon|mazagon/i, "Mazgaon"],
  [/bhiwandi/i, "Bhiwandi"],
  [/malegaon/i, "Malegaon"],
  [/rto|courier|delhivery|bluedart/i, "Courier RTO"],
];

const UNIT_PATTERN =
  /(\d+(?:\.\d+)?)\s*(dzn|dozens?|dz|boxes?|box|pcs|pc|pieces?|nos?|nag)\b/i;
const RATE_PATTERN = /(?:@|x|rate\s*[:\-]?|rs\.?|₹)\s*₹?\s*(\d+(?:\.\d+)?)/i;
const PHONE_PATTERN = /(?:\+91[\s-]?)?\b([6-9]\d{9})\b/;
// 2-digit state + 10-char PAN + entity digit + 'Z' + checksum = 15 chars.
const GSTIN_PATTERN = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z])\b/i;

const ORG_HINT =
  /\b(stores?|stor|traders?|enterprise|medical|medicos|agency|pharma|pharmacy|chemists?|mart|shop|general|distributors?|kirana|sons|bros|brothers|and\s+sons|khan|stores)\b/i;

const STOP_TOKENS = new Set([
  "WITH",
  "THE",
  "AND",
  "FOR",
  "OF",
  "ML",
  "GM",
  "G",
  "KG",
  "PCS",
  "PC",
  "DZN",
  "BOX",
  "BOXES",
  "PACK",
  "PACKS",
  "SAMPLE",
  "FREE",
  "NEW",
  "RATE",
  "QTY",
  "NOS",
  "NAG",
  "PIECE",
  "PIECES",
  "DOZEN",
]);

const PRODUCT_TOKENS = new Map<string, Set<string>>(
  PRODUCTS.map((p) => [
    p.id,
    new Set(
      p.name
        .toUpperCase()
        .replace(/[^A-Z0-9 ]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOP_TOKENS.has(t))
    ),
  ])
);

function normalizeToken(token: string): string {
  return token.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function stripTimestamps(line: string): string {
  let out = line.trim();
  out = out.replace(
    /^\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\]?\s*[-–]?\s*/i,
    ""
  );
  out = out.replace(/^\d{1,2}:\d{2}\s*(?:am|pm)?\s*[-–]\s*/i, "");
  out = out.replace(/^[~*\-•]+\s*/, "");
  return out.trim();
}

function isNoise(line: string): boolean {
  const l = line.toLowerCase();
  if (!l) return true;
  return (
    l.includes("messages and calls are end-to-end encrypted") ||
    l.includes("joined using this group's invite link") ||
    l.includes("created group") ||
    l.includes("changed the subject") ||
    l.includes("changed this group's icon") ||
    l.includes("added you") ||
    l.includes("left") ||
    l === "you" ||
    l.startsWith("image omitted") ||
    l.startsWith("<media omitted>") ||
    l.startsWith("video omitted") ||
    l.startsWith("audio omitted") ||
    l.startsWith("document omitted") ||
    l.startsWith("sticker omitted") ||
    l.includes("this message was deleted") ||
    l === "ok" ||
    l === "okay" ||
    l === "thanks" ||
    l === "thank you" ||
    l === "noted" ||
    l === "👍"
  );
}

function isSampleHeader(line: string): boolean {
  return /^(?:🎁\s*)?(?:free\s*)?samples?\s*[:\-–]/i.test(line);
}

function isNumberedHeader(line: string): boolean {
  const m = /^\s*\d{1,2}\s*[).\-:]\s+(.+)$/.exec(line);
  if (!m) return false;
  const rest = m[1];
  if (UNIT_PATTERN.test(rest)) return false;
  if (RATE_PATTERN.test(rest)) return false;
  return /[A-Za-z]{3,}/.test(rest);
}

function looksLikePartyHeader(line: string): boolean {
  if (UNIT_PATTERN.test(line) || RATE_PATTERN.test(line)) return false;
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 10) return false;
  if (ORG_HINT.test(line)) return true;
  const upper = line.replace(/[^A-Za-z]/g, "");
  if (upper.length < 5) return false;
  const allCaps = upper === upper.toUpperCase();
  return allCaps && !/[:@]/.test(line);
}

function unitFromRaw(raw: string): UnitInput {
  const u = raw.toLowerCase();
  if (u.startsWith("d") || u === "dz") return "dzn";
  if (u.startsWith("box")) return "boxes";
  return "pcs";
}

export function matchProduct(query: string): { productId: string | null; matchedName: string | null; confidence: number } {
  const clean = query
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return { productId: null, matchedName: null, confidence: 0 };
  const tokens = clean
    .split(" ")
    .map(normalizeToken)
    .filter((t) => t.length > 1 && !STOP_TOKENS.has(t) && !/^\d+$/.test(t));
  if (tokens.length === 0) return { productId: null, matchedName: null, confidence: 0 };

  let best: { id: string; name: string; score: number } | null = null;
  for (const product of PRODUCTS) {
    const pt = PRODUCT_TOKENS.get(product.id)!;
    let hit = 0;
    for (const token of tokens) {
      if (pt.has(token)) {
        hit += 1;
        continue;
      }
      // allow partial match on longer tokens (e.g. KALAUNJI vs KALONJI is handled by fuzzy below)
      let partial = false;
      pt.forEach((candidate) => {
        if (!partial && (candidate.startsWith(token) || token.startsWith(candidate)) && token.length >= 4) {
          partial = true;
        }
      });
      if (partial) hit += 0.7;
    }
    const coverage = hit / tokens.length;
    const nameUpper = product.name.toUpperCase();
    const contains = nameUpper.includes(clean) ? 0.25 : 0;
    const score = coverage + contains;
    if (!best || score > best.score) best = { id: product.id, name: product.name, score };
  }
  if (!best) return { productId: null, matchedName: null, confidence: 0 };
  const confidence = Math.min(1, Math.round(best.score * 100) / 100);
  if (confidence < 0.45) return { productId: null, matchedName: null, confidence };
  return { productId: best.id, matchedName: best.name, confidence };
}

function parseQty(line: string): { qty: number; unit: UnitInput; consumed: string } | null {
  const m = UNIT_PATTERN.exec(line);
  if (!m) return null;
  const qty = Number(m[1]);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  return {
    qty,
    unit: unitFromRaw(m[2]),
    consumed: line.replace(m[0], " "),
  };
}

function buildLine(raw: string, isSample: boolean, rateHint: number | null): ParsedLine | null {
  let text = raw.trim();
  if (!text) return null;
  text = text.replace(/^(?:free\s*)?samples?\s*[:\-–]\s*/i, "");
  text = text.replace(/^(?:order|item)\s*\d*\s*[)\-.:]\s*/i, "");
  const qtyInfo = parseQty(text);
  const rateMatch = RATE_PATTERN.exec(text);
  const rate = rateMatch ? Number(rateMatch[1]) : rateHint;

  let qty = qtyInfo?.qty ?? (isSample ? 1 : 0);
  let unit: UnitInput = qtyInfo?.unit ?? "pcs";
  if (!qtyInfo && !isSample) return null;

  let productQuery = text;
  if (qtyInfo) productQuery = productQuery.replace(UNIT_PATTERN, " ");
  if (rateMatch) productQuery = productQuery.replace(RATE_PATTERN, " ");
  productQuery = productQuery
    .replace(/\b(qty|quantity|rate|amount|total)\b\s*[:=\-]?/gi, " ")
    .replace(/[|•]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!productQuery || productQuery.length < 2) return null;

  const match = matchProduct(productQuery);
  return {
    raw: raw.trim(),
    productId: match.productId,
    productName: productQuery,
    matchedName: match.matchedName,
    qty,
    unit,
    pcs: 0, // resolved server-side against master box pack quantities
    rate: rate ?? null,
    confidence: match.confidence,
  };
}

function extractMarket(text: string): MarketName | null {
  for (const [re, market] of MARKET_HINTS) if (re.test(text)) return market;
  return null;
}

export function parseWhatsAppOrders(text: string): ParsedOrder[] {
  const lines = text
    .split(/\r?\n/)
    .map(stripTimestamps)
    .filter((l) => !isNoise(l));

  const blocks: Array<{ partyLine: string | null; lines: string[] }> = [];
  let current: { partyLine: string | null; lines: string[] } = { partyLine: null, lines: [] };
  let hasItems = false;

  const flush = () => {
    if (current.lines.length > 0 || current.partyLine) blocks.push(current);
    current = { partyLine: null, lines: [] };
    hasItems = false;
  };

  for (const line of lines) {
    const numbered = isNumberedHeader(line);
    const partyish = looksLikePartyHeader(line) && hasItems;
    if (numbered || partyish) {
      flush();
      current.partyLine = line.replace(/^\s*\d{1,2}\s*[).\-:]\s+/, "").trim();
      continue;
    }
    if (!current.partyLine && looksLikePartyHeader(line) && !isSampleHeader(line)) {
      current.partyLine = line.trim();
      continue;
    }
    current.lines.push(line);
    if (UNIT_PATTERN.test(line) || isSampleHeader(line)) hasItems = true;
  }
  flush();

  const orders: ParsedOrder[] = [];

  for (const block of blocks) {
    // The party header carries phone/GSTIN/market, so it must be part of the scanned text.
    const combined = [block.partyLine ?? "", ...block.lines].join("\n");
    let party = block.partyLine ?? "";
    if (!party) {
      const candidate = block.lines.find((l) => looksLikePartyHeader(l));
      party = candidate ?? "";
    }
    const phone = PHONE_PATTERN.exec(combined)?.[1] ?? "";
    const gstin = (GSTIN_PATTERN.exec(combined)?.[1] ?? "").toUpperCase();
    const market = extractMarket(combined) ?? extractMarket(party);

    const cleanedParty = party
      .replace(PHONE_PATTERN, "")
      .replace(GSTIN_PATTERN, "")
      .replace(/\bGSTIN\b\s*:?/gi, "")
      .replace(/\b(?:crawford\s+market|mazgaon|mazagon|bhiwandi|malegaon)\b/gi, "")
      .replace(/[,\-–|]+$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    const items: ParsedLine[] = [];
    const samples: ParsedLine[] = [];
    let sampleMode = false;
    let address = "";
    let notes: string[] = [];

    for (const line of block.lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (isSampleHeader(trimmed)) {
        sampleMode = true;
        const inline = trimmed.replace(/^(?:🎁\s*)?(?:free\s*)?samples?\s*[:\-–]\s*/i, "").trim();
        if (inline) {
          for (const part of inline.split(/[,;]/)) {
            const parsed = buildLine(part, true, 0);
            if (parsed) samples.push(parsed);
          }
        }
        continue;
      }
      if (trimmed === cleanedParty) continue;
      if (PHONE_PATTERN.test(trimmed) && !UNIT_PATTERN.test(trimmed)) {
        if (!address && trimmed.length > 12) address = trimmed;
        continue;
      }
      if (GSTIN_PATTERN.test(trimmed) && !UNIT_PATTERN.test(trimmed)) continue;

      const segments = trimmed.split(/(?:\s+\+\s+|,)/).map((s) => s.trim()).filter(Boolean);
      for (const segment of segments) {
        const parsed = buildLine(segment, sampleMode, sampleMode ? 0 : null);
        if (parsed) {
          (sampleMode ? samples : items).push(parsed);
        } else if (!UNIT_PATTERN.test(segment) && segment.length > 3 && segment.length < 140) {
          if (/^(note|notes|deliver|send|dispatch|before|urgent)\b/i.test(segment)) {
            notes.push(segment);
          } else if (!address && /(road|street|shop|godown|market|nagar|mumbai|thane|area|estate)/i.test(segment)) {
            address = segment;
          }
        }
      }
    }

    if (items.length === 0 && samples.length === 0) continue;

    orders.push({
      party: cleanedParty || "Unknown Party",
      market,
      phone,
      gstin,
      address,
      notes: notes.join(" · "),
      items,
      samples,
      rawText: block.lines.join("\n"),
    });
  }

  return orders;
}

/** Group 2 marketing-team sample announcement → standalone sample request. */
export function parseSampleAnnouncement(text: string): {
  party: string;
  market: MarketName | null;
  phone: string;
  samples: ParsedLine[];
  notes: string;
} {
  const lines = text
    .split(/\r?\n/)
    .map(stripTimestamps)
    .filter((l) => !isNoise(l));

  const partyLine = lines.find((l) => looksLikePartyHeader(l)) ?? lines[0] ?? "Marketing sample request";
  const phone = PHONE_PATTERN.exec(text)?.[1] ?? "";
  const market = extractMarket(text);
  const party = partyLine
    .replace(/^\s*\d{1,2}\s*[).\-:]\s+/, "")
    .replace(PHONE_PATTERN, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  const samples: ParsedLine[] = [];
  for (const line of lines) {
    if (line === partyLine) continue;
    for (const segment of line.split(/,|;/).map((s) => s.trim())) {
      const parsed = buildLine(segment, true, 0);
      if (parsed) samples.push(parsed);
    }
  }
  return { party, market, phone, samples, notes: text.trim().slice(0, 400) };
}
