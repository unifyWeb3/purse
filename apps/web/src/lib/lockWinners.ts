import type { NewEntry } from "@purse/client";
import { parseAddressInput } from "./address";
import { formatUsdCents, parseUsdToCents } from "./format";
import { parseWinnerList, winnerErrors, winnerWarnings, type WinnerInput } from "./winnerList";

/** A lock pays at most this many winners (contracts/clasp/src/lib.rs). */
export const MAX_LOCK_WINNERS = 20;

export interface LockRow {
  number: number;
  input: WinnerInput;
  /** What must change in this row before it can be used, or null. */
  problem: string | null;
  /** What is only worth a second look. */
  warning: string | null;
  cents: bigint | null;
  entry: NewEntry | null;
}

export type LockList =
  | { ok: false; error: string }
  | {
      ok: true;
      rows: LockRow[];
      total: bigint;
      /** Total minus what was promised: below 0 is missing, above 0 is too much. */
      difference: bigint;
      /** Set only when every row is right, the count fits and the total equals the promise. */
      entries: NewEntry[] | null;
    };

/** The words for a total that isn't the promise, or null when it is. */
export function totalProblem(difference: bigint): string | null {
  if (difference === 0n) return null;
  return difference < 0n ? `The prizes are ${formatUsdCents(-difference)} short of the locked total. Add that to a winner or add a winner` : `The prizes are ${formatUsdCents(difference)} over the locked total. Take that off a winner or remove a winner`;
}

/**
 * Reads a spreadsheet as the list a lock may pay. Stricter than a run: every winner needs an
 * address, because a lock can't make claim links yet, and the dollars must add up to exactly
 * what was promised.
 */
export function readLockList(text: string, promisedCents: bigint): LockList {
  const parsed = parseWinnerList(text);
  if (!parsed.ok) return parsed;
  const warnings = winnerWarnings(parsed.winners);
  const rows = parsed.winners.map((input, i): LockRow => {
    const number = i + 1;
    const issues = winnerErrors(input);
    const usd = parseUsdToCents(input.usd);
    const warning = [warnings[i].label, warnings[i].address].filter(Boolean).join(". ") || null;
    const base = { number, input, warning, cents: usd.ok ? usd.cents : null };
    if (input.mode === "claim") return { ...base, problem: `Winner ${number} has no address. A lock can't make claim links yet, so ask them for a G… or M… address`, entry: null };
    const problem = [issues.label, issues.usd, issues.address].filter(Boolean).join(". ") || null;
    const address = parseAddressInput(input.address);
    return { ...base, problem, entry: problem === null && usd.ok && address.ok ? { label: input.label.trim(), usdCents: usd.cents, destination: address.destination } : null };
  });
  const total = rows.reduce((sum, r) => sum + (r.cents ?? 0n), 0n);
  const difference = total - promisedCents;
  const fits = rows.length <= MAX_LOCK_WINNERS && difference === 0n && rows.every((r) => r.entry !== null);
  return { ok: true, rows, total, difference, entries: fits ? rows.map((r) => r.entry!) : null };
}
