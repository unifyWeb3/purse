import type { Refusal, RefusalReason } from "@purse/client";
import { formatBps, formatDuration, formatRate, formatUtcTime } from "./format";

export interface RefusalCopy {
  /** Short title, e.g. "RedStone price is stale". */
  title: string;
  /** One-line plain summary including observed vs limit. */
  summary: string;
  /** What the rule requires, in plain words. */
  rule: string;
}

export const REFUSAL_HEADLINE = "Nothing was paid.";

function ageAt(observedAt: number, ts: number): number | null {
  if (!Number.isFinite(observedAt) || !Number.isFinite(ts) || ts <= 0 || observedAt <= 0) return null;
  return observedAt - ts;
}

function feedAgeText(observedAt: number, ts: number): string | null {
  const age = ageAt(observedAt, ts);
  if (age === null) return null;
  if (age < 0) return `${formatDuration(-age)} in the future`;
  return `${formatDuration(age)} old`;
}

function staleSummary(
  source: string,
  observedAt: number,
  ts: number,
  maxAge: number,
): string {
  const age = feedAgeText(observedAt, ts);
  if (age === null) return `${source} price is stale (age unavailable, limit ${formatDuration(maxAge)}).`;
  return `${source} price is stale (${age}, limit ${formatDuration(maxAge)}).`;
}

/**
 * Plain-word explanation for an on-chain refusal. Never uses internal names
 * (function names, integer widths, base units) in visible copy.
 */
export function describeRefusal(refusal: Refusal): RefusalCopy {
  const observedAt = refusal.observedAt;
  const reason: RefusalReason = refusal.reason;

  switch (reason) {
    case "reflector_unavailable":
      return {
        title: "Reflector price unavailable",
        summary: "Reflector didn't return a usable XLM price, so the rate couldn't be checked.",
        rule: `Both price sources must answer. Reflector must be no older than ${formatDuration(refusal.reflectorMaxAge)}.`,
      };
    case "redstone_unavailable":
      return {
        title: "RedStone price unavailable",
        summary: "RedStone didn't return a usable XLM price, so the rate couldn't be checked.",
        rule: `Both price sources must answer. RedStone must be no older than ${formatDuration(refusal.redstoneMaxAge)}.`,
      };
    case "reflector_future":
      return {
        title: "Reflector timestamp is in the future",
        summary: "Reflector's price timestamp is ahead of the ledger clock, so it can't be trusted yet.",
        rule: "Both price timestamps must be at or before the ledger time.",
      };
    case "redstone_future":
      return {
        title: "RedStone timestamp is in the future",
        summary: "RedStone's price timestamp is ahead of the ledger clock, so it can't be trusted yet.",
        rule: "Both price timestamps must be at or before the ledger time.",
      };
    case "reflector_stale":
      return {
        title: "Reflector price is stale",
        summary: staleSummary("Reflector", observedAt, refusal.reflectorTs, refusal.reflectorMaxAge),
        rule: `Reflector prices must be no older than ${formatDuration(refusal.reflectorMaxAge)} at the moment of payment.`,
      };
    case "redstone_stale":
      return {
        title: "RedStone price is stale",
        summary: staleSummary("RedStone", observedAt, refusal.redstoneTs, refusal.redstoneMaxAge),
        rule: `RedStone prices must be no older than ${formatDuration(refusal.redstoneMaxAge)} at the moment of payment.`,
      };
    case "divergent":
      return {
        title: "Prices differ too much",
        summary: `The two price sources differ by ${formatBps(refusal.divergenceBps)}, over the ${formatBps(refusal.maxDivergenceBps)} limit.`,
        rule: `Reflector and RedStone must be within ${formatBps(refusal.maxDivergenceBps)} of each other.`,
      };
    default:
      return {
        title: "Price check refused",
        summary: "The price feeds didn't meet the payout rules, so nothing was paid.",
        rule: `Reflector must be no older than ${formatDuration(refusal.reflectorMaxAge)}, RedStone no older than ${formatDuration(refusal.redstoneMaxAge)}, and the two within ${formatBps(refusal.maxDivergenceBps)}.`,
      };
  }
}

/** Compact one-line description used in history tables. */
export function refusalSummary(refusal: Refusal): string {
  return describeRefusal(refusal).summary;
}

/** True when a refusal carries usable readings for both sources. */
export function hasBothPrices(refusal: Refusal): boolean {
  return refusal.reflectorPrice > 0n && refusal.redstonePrice > 0n;
}

/** Format one side's price or "unavailable" (zero means absent on-chain). */
export function refusalPriceText(price: bigint): string {
  return price > 0n ? formatRate(price) : "unavailable";
}

/** Format one side's timestamp or "unavailable" (zero means absent on-chain). */
export function refusalTimeText(ts: number): string {
  return ts > 0 ? formatUtcTime(ts) : "unavailable";
}

export function refusalAgeText(refusal: Refusal, ts: number): string {
  const age = ageAt(refusal.observedAt, ts);
  if (age === null) return "unavailable";
  if (age < 0) return `${formatDuration(-age)} in the future`;
  return formatDuration(age);
}

/** "15m / 6h / 2.00%" — limits in force for a refusal. */
export function refusalLimitsText(refusal: Pick<Refusal, "reflectorMaxAge" | "redstoneMaxAge" | "maxDivergenceBps">): string {
  return `${formatDuration(refusal.reflectorMaxAge)} / ${formatDuration(refusal.redstoneMaxAge)} / ${formatBps(refusal.maxDivergenceBps)}`;
}
