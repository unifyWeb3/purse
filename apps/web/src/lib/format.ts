import { stroopsForUsdCents } from "@purse/client/encoding";

/** 1 XLM = 10,000,000 stroops (7 decimals). */
export const STROOPS_PER_XLM = 10_000_000n;
/** Contract prices are 14-decimal fixed point USD per XLM. */
export const PRICE_SCALE = 10n ** 14n;

const XLM_DECIMALS = 7;
const PRICE_DECIMALS = 14;

function absBigint(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Format integer USD cents as `$1,234.56`; missing data reads "unavailable". */
export function formatUsdCents(cents: bigint | null | undefined): string {
  if (cents === null || cents === undefined) return "unavailable";
  const negative = cents < 0n;
  const abs = absBigint(cents);
  const whole = groupDigits((abs / 100n).toString());
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}$${whole}.${frac}`;
}

/** Format integer USD cents without the currency sign (`4,000.00`). */
export function formatCentsPlain(cents: bigint | null | undefined): string {
  if (cents === null || cents === undefined) return "unavailable";
  const negative = cents < 0n;
  const abs = absBigint(cents);
  const whole = groupDigits((abs / 100n).toString());
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export type ParseUsdResult =
  | { ok: true; cents: bigint }
  | { ok: false; error: string };

/**
 * Parse a USD amount typed by an organizer into integer cents. Strict: at most
 * two decimals, greater than zero, no invented rounding.
 */
export function parseUsdToCents(input: string): ParseUsdResult {
  const typed = input.trim().replace(/^(-?)\$\s*/, "$1");
  // "12,50" means 12.50 in much of the world, so a comma is only read as a thousands mark.
  if (typed.includes(",") && !/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(typed)) {
    return { ok: false, error: "Use a dot for cents, like 1,250.00" };
  }
  const cleaned = typed.replace(/,/g, "");
  if (cleaned === "") {
    return { ok: false, error: "Enter an amount greater than $0.00" };
  }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { ok: false, error: "Enter an amount like 125.00" };
  }
  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePart, fracRaw = ""] = unsigned.split(".");
  if (fracRaw.length > 2) {
    return { ok: false, error: "Use at most 2 decimal places (for example 125.50)" };
  }
  const whole = wholePart.replace(/^0+(?=\d)/, "");
  if (whole.length > 15) {
    return { ok: false, error: "That amount is too large" };
  }
  const cents = BigInt(whole) * 100n + BigInt((fracRaw + "00").slice(0, 2));
  if (negative || cents <= 0n) {
    return { ok: false, error: "Enter an amount greater than $0.00" };
  }
  return { ok: true, cents };
}

/**
 * Format a stroop amount (7-decimal XLM) with grouping and tabular digits.
 * `minFractionDigits` trims trailing zeros down to that many decimals; by
 * default all 7 decimals are shown so paid amounts stay exact.
 */
export function formatXlm(stroops: bigint | null | undefined, minFractionDigits = XLM_DECIMALS): string {
  if (stroops === null || stroops === undefined) return "unavailable";
  const negative = stroops < 0n;
  const abs = absBigint(stroops);
  const whole = groupDigits((abs / STROOPS_PER_XLM).toString());
  let frac = (abs % STROOPS_PER_XLM).toString().padStart(XLM_DECIMALS, "0");
  if (minFractionDigits < XLM_DECIMALS) {
    frac = frac.slice(0, XLM_DECIMALS);
    const trimmed = frac.replace(/0+$/, "");
    frac = trimmed.length < minFractionDigits ? frac.slice(0, minFractionDigits) : trimmed;
  }
  const sign = negative ? "-" : "";
  return frac.length > 0 ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

/** An estimate or balance to two decimals, rounded down. Paid amounts always use `formatXlm`. */
export function formatXlmRounded(stroops: bigint): string {
  return formatXlm(stroops - (stroops % 100_000n), 2);
}

/** Truncate a 14-dp price to a readable decimal string (never rounds up). */
function priceDecimal(price: bigint, decimals: number): { whole: string; frac: string } {
  const whole = price / PRICE_SCALE;
  const fracFull = (price % PRICE_SCALE).toString().padStart(PRICE_DECIMALS, "0");
  return { whole: whole.toString(), frac: fracFull.slice(0, decimals) };
}

/**
 * Format a 14-decimal fixed-point USD-per-XLM price. Displays at most 8
 * decimals (truncated), at least 6, trimming trailing zeros. A positive price
 * that is smaller than the display precision shows more digits rather than
 * pretending to be zero. Zero / missing prices read "unavailable".
 */
export function formatRate(
  price: bigint | null | undefined,
  opts: { minFrac?: number; maxFrac?: number } = {},
): string {
  if (price === null || price === undefined || price <= 0n) return "unavailable";
  const maxFrac = Math.min(Math.max(opts.maxFrac ?? 8, 0), PRICE_DECIMALS);
  const minFrac = Math.min(Math.max(opts.minFrac ?? 6, 0), maxFrac);
  let decimals = maxFrac;
  if (maxFrac < PRICE_DECIMALS && price < PRICE_SCALE && priceDecimal(price, maxFrac).frac.replace(/0/g, "") === "") {
    // Too small for the usual display precision: show the exact value.
    decimals = PRICE_DECIMALS;
  }
  const { whole, frac: cut } = priceDecimal(price, decimals);
  let frac = cut.replace(/0+$/, "");
  if (frac.length < minFrac) frac = cut.slice(0, minFrac);
  return `${groupDigits(whole)}.${frac}`;
}

/** Exact 14-decimal USD-per-XLM price, e.g. `0.09381200000000`. */
export function formatRateExact(price: bigint | null | undefined): string {
  if (price === null || price === undefined || price <= 0n) return "unavailable";
  const { whole, frac } = priceDecimal(price, PRICE_DECIMALS);
  return `${groupDigits(whole)}.${frac}`;
}

/** XLM received for one US dollar at a 14-dp USD-per-XLM median price. */
export function formatXlmPerUsd(medianPrice: bigint | null | undefined): string {
  if (medianPrice === null || medianPrice === undefined || medianPrice <= 0n) return "unavailable";
  const oneDollarStroops = stroopsForUsdCents(100n, medianPrice);
  return formatXlm(oneDollarStroops, 4);
}

/** XLM for a USD-cent amount at the given 14-dp median price (floor). */
export function quoteStroops(usdCents: bigint, medianPrice: bigint): bigint {
  if (usdCents < 0n) throw new RangeError("USD amount must not be negative");
  if (medianPrice <= 0n) throw new RangeError("Price must be positive");
  return stroopsForUsdCents(usdCents, medianPrice);
}

/**
 * Basis points as a percentage with two decimals. Observed divergences and
 * limits are reported in basis points on-chain: 200 bps => "2.00%".
 */
export function formatBps(bps: number | bigint): string {
  const value = typeof bps === "bigint" ? bps : BigInt(Math.trunc(bps));
  const negative = value < 0n;
  const abs = absBigint(value);
  const whole = (abs / 100n).toString();
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}%`;
}

/** Human duration for ages and limits: 45s / 2m / 6h / 6h 12m / 1d 4h. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "unavailable";
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return h === 0 ? `${d}d` : `${d}d ${h}h`;
}

function utcFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
}

function timestampMs(ts: number | null | undefined): number | null {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return null;
  return ts * 1000;
}

/** `14:02:11 UTC`; zero / missing timestamps read "unavailable". */
export function formatUtcTime(ts: number | null | undefined): string {
  const ms = timestampMs(ts);
  if (ms === null) return "unavailable";
  try {
    return `${utcFormatter({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(ms)} UTC`;
  } catch {
    return "unavailable";
  }
}

/** `21 Dec 2026`; zero / missing timestamps read "unavailable". */
export function formatUtcDate(ts: number | null | undefined): string {
  const ms = timestampMs(ts);
  if (ms === null) return "unavailable";
  try {
    return utcFormatter({ day: "numeric", month: "short", year: "numeric" }).format(ms);
  } catch {
    return "unavailable";
  }
}

/** `21 Dec 2026, 14:02:11 UTC`; zero / missing timestamps read "unavailable". */
export function formatUtcDateTime(ts: number | null | undefined): string {
  const ms = timestampMs(ts);
  if (ms === null) return "unavailable";
  try {
    return `${utcFormatter({
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "short",
    }).format(ms)}`;
  } catch {
    return "unavailable";
  }
}

/** `21 Dec 2026, 14:02 UTC` (no seconds) for deadlines. */
export function formatUtcDeadline(ts: number | null | undefined): string {
  const ms = timestampMs(ts);
  if (ms === null) return "unavailable";
  try {
    return `${utcFormatter({
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(ms)} UTC`;
  } catch {
    return "unavailable";
  }
}

/** Age of a feed timestamp at a reference time, or null when unavailable. */
export function ageSeconds(referenceTs: number, feedTs: number): number | null {
  if (!Number.isFinite(referenceTs) || !Number.isFinite(feedTs) || feedTs <= 0) return null;
  return referenceTs - feedTs;
}

export function formatAge(referenceTs: number, feedTs: number): string {
  const age = ageSeconds(referenceTs, feedTs);
  if (age === null) return "unavailable";
  if (age < 0) return `in ${formatDuration(-age)}`;
  return `${formatDuration(age)} ago`;
}

/** `GABFQI…KJNL6` — middle-ellipsized address or hash. */
export function shortAddress(value: string, head = 6, tail = 6): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** "Ada, Bo and 3 more": enough to recognise who is meant. */
export function nameList(winners: { label: string }[], shown = 5): string {
  const names = winners.slice(0, shown).map((w) => w.label).join(", ");
  return winners.length > shown ? `${names} and ${winners.length - shown} more` : names;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
