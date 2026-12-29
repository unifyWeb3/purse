import type { Run } from "@purse/client";
import type { Lock } from "@purse/client/clasp";
import type { Tone } from "./entryView";
import { usdByOutcome } from "./conservation";

export interface PrizeSums {
  /** Cents that arrived at a winner, paid directly or claimed. */
  paid: bigint;
  /** Cents held in the contract for a winner who hasn't claimed. */
  waiting: bigint;
  /** Cents listed in a run and not sent. */
  unpaid: bigint;
}

/** Where the prizes of these runs stand. A prize that went back to the organizer is in none of the three. */
export function prizeSums(runs: Pick<Run, "entries">[]): PrizeSums {
  const entries = runs.flatMap((r) => r.entries);
  const { paid, held } = usdByOutcome(entries);
  const unpaid = entries.reduce((sum, e) => (e.status === "pending" ? sum + e.usdCents : sum), 0n);
  return { paid, waiting: held, unpaid };
}

/** A lock's own state in a few words. `now` is in seconds. */
export function lockStatus(lock: Pick<Lock, "state" | "agreedHex" | "decideBy">, now: number): { label: string; tone: Tone } {
  if (lock.state.kind === "paid") return { label: "Paid", tone: "ok" };
  if (lock.state.kind === "returned") return { label: "Returned to the sponsor", tone: "muted" };
  if (lock.agreedHex !== null) return { label: "Judges agreed, not paid yet", tone: "accent" };
  if (now > lock.decideBy) return { label: "Judging time is over, not paid", tone: "warn" };
  return { label: "Waiting for the judges", tone: "accent" };
}
