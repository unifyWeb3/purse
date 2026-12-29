import { leaveOutAfter, sealedFreeAfter, type Ballot, type Lock } from "@purse/client/clasp";
import { encodeMuxedAddress, type Destination, type Run } from "@purse/client";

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

/** Judges who scored, and hold the count up by not covering for a missing one. */
export const silentJudges = (ballot: Ballot): number[] => ballot.cast.flatMap((c, i) => (c && !ballot.covered[i] ? [i] : []));

/** Can the silent ones be left out now? Only if enough others are there to go on. */
export const canLeaveOut = (lock: Lock, ballot: Ballot, now: number): boolean => now > leaveOutAfter(lock, ballot) && silentJudges(ballot).length > 0 && ballot.covered.filter(Boolean).length >= lock.needed;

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

const addressOf = (d: Destination): string => (d.kind === "claim" ? "" : d.kind === "muxed" ? encodeMuxedAddress(d.address, d.id) : d.address);

/**
 * The ranking as the contract makes it: highest total first, the same total the same place, then the
 * order in the lock. A prize is found by its address, which no two entries share. Names can be the same.
 */
export function ranking(totals: number[], entries: Ballot["entries"], run: Run | null): Place[] {
  return totals
    .map((total, entry) => ({
      entry,
      total,
      place: 1 + totals.filter((t) => t > total).length,
      shared: totals.filter((t) => t === total).length > 1,
      cents: run?.entries.find((e) => addressOf(e.destination) === addressOf(entries[entry].destination))?.usdCents ?? 0n,
    }))
    .sort((a, b) => a.place - b.place || a.entry - b.entry);
}
