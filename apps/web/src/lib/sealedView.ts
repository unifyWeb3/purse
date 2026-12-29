import { sealedFreeAfter, type Ballot, type Lock } from "@purse/client/clasp";
import type { Run } from "@purse/client";

/**
 * Where a judging in secret stands. `scoring`: judges can still hand in sheets. `covering`: the time
 * is up, a judge never scored, and the others' devices have to take them out of the sum. `ready`:
 * anyone can count. `failed`: too few scored, or nobody counted in time, so the money can go back.
 */
export type SealedPhase = "scoring" | "covering" | "ready" | "failed" | "paid" | "returned";

export function sealedPhase(lock: Lock, ballot: Ballot, now: number): SealedPhase {
  if (lock.state.kind !== "locked") return lock.state.kind;
  const sheets = ballot.cast.filter(Boolean).length;
  if (now > sealedFreeAfter(lock, ballot)) return "failed";
  if (sheets === ballot.cast.length) return "ready";
  if (now <= lock.decideBy) return "scoring";
  if (sheets < lock.needed) return "failed";
  return ballot.cast.every((c, i) => !c || ballot.covered[i]) ? "ready" : "covering";
}

export const missingJudges = (ballot: Ballot): number[] => ballot.cast.flatMap((c, i) => (c ? [] : [i]));

/** A score's 64 bytes out of a judge's sealed sheet. */
export const sealOf = (sheetHex: string, entry: number): string => sheetHex.slice(entry * 128, (entry + 1) * 128);

export interface Place {
  entry: number;
  place: number;
  /** Shared with others who have the same total. */
  shared: boolean;
  total: number;
  /** What the contract paid, read from the run. 0 when nothing. */
  cents: bigint;
}

/** The ranking as the contract makes it: highest total first, the same total the same place, then the order in the lock. */
export function ranking(totals: number[], labels: string[], run: Run | null): Place[] {
  return totals
    .map((total, entry) => ({
      entry,
      total,
      place: 1 + totals.filter((t) => t > total).length,
      shared: totals.filter((t) => t === total).length > 1,
      cents: run?.entries.find((e) => e.label === labels[entry] && e.usdCents > 0n)?.usdCents ?? 0n,
    }))
    .sort((a, b) => a.place - b.place || a.entry - b.entry);
}
