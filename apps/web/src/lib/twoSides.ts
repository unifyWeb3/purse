import type { Entry, RateProof, Run } from "@purse/client";
import { entryStatus } from "./entryView";
import { formatRate, formatUsdCents, formatUtcDate, formatUtcDeadline, formatXlm } from "./format";
import { roundByEntry } from "./rounds";

/** One prize of a paid run, with the payment that funded it. Both sides of the front page read from this. */
export interface SidesFacts {
  entry: Entry;
  proof: RateProof;
  /** 1-based round that paid it. */
  round: number;
  /** The whole payment it was part of. */
  paidStroops: bigint;
  paidCents: bigint;
  winners: number;
}

const WAITING_FIRST: Record<Entry["status"], number> = { held: 0, claimed: 1, paid: 2, reclaimed: 3, pending: 4 };

/**
 * The prize to show from both sides: one with a claim link if there is one, because its two sides
 * differ most. Null when nothing was paid, so there is nothing real to show.
 */
export function sidesFacts(run: Run): SidesFacts | null {
  const rounds = roundByEntry(run.receipts);
  const paid = run.entries.filter((e) => rounds.has(e.index) && e.stroops > 0n);
  if (paid.length === 0) return null;
  const claims = paid.filter((e) => e.destination.kind === "claim");
  const pool = claims.length > 0 ? claims : paid;
  const entry = [...pool].sort((a, b) => WAITING_FIRST[a.status] - WAITING_FIRST[b.status] || a.index - b.index)[0];
  const round = rounds.get(entry.index)!;
  const receipt = run.receipts[round - 1];
  return { entry, proof: receipt.rate, round, paidStroops: receipt.paidStroops, paidCents: receipt.paidUsdCents, winners: receipt.payouts.length };
}

/** The same figures, worded once, so the two sides can't drift apart. */
export function sharedFigures(f: SidesFacts) {
  return {
    usd: formatUsdCents(f.entry.usdCents),
    xlm: `${formatXlm(f.entry.stroops)} XLM`,
    rate: `$${formatRate(f.proof.medianPrice)}`,
    date: formatUtcDate(f.proof.observedAt),
  };
}

/** What the winner of this prize reads about where it is now. */
export function winnerSentence(entry: Entry, now: number): string {
  const when = formatUtcDeadline(entry.deadline);
  switch (entry.status) {
    case "held":
      return now > entry.deadline ? `The time to claim it ran out on ${when}. Only the organizer can take it back now.` : `It is waiting for you until ${when}. Open the link the organizer sent you and claim it with a passkey or your own wallet.`;
    case "claimed":
      return "It was claimed, and the XLM is in the winner's account.";
    case "reclaimed":
      return "The claim time passed and it went back to the organizer.";
    case "paid":
      return "It arrived in the winner's wallet when the organizer paid.";
    case "pending":
      return "The organizer hasn't paid it yet.";
  }
}

export const winnerChip = (entry: Entry) => entryStatus(entry, true);
