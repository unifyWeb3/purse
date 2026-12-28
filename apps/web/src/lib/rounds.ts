import type { Entry, Receipt, Run } from "@purse/client";
import type { RunTxs } from "./runTxs";

/** Entries still waiting to be paid. */
export function pendingEntries(run: Pick<Run, "entries">): Entry[] {
  return run.entries.filter((e) => e.status === "pending");
}

/**
 * How much of a run has been paid. A run is "part" paid when at least one
 * round happened but some entries are still Pending (blocked or left out).
 * Run status "paid" only means at least one payment: use entry status.
 */
export type PaymentState = "none" | "part" | "full";

export function paymentState(run: Pick<Run, "entries" | "receipts">): PaymentState {
  if (run.receipts.length === 0) return "none";
  return pendingEntries(run).length > 0 ? "part" : "full";
}

/**
 * What to call the sum of all payments. The organizer has sent it, but a prize that waits for its
 * winner hasn't reached anyone, so it isn't called paid.
 */
export function totalLabel(run: Pick<Run, "entries" | "receipts">): string {
  const waits = run.entries.some((e) => e.status === "held");
  if (paymentState(run) === "part") return waits ? "Sent so far" : "Paid so far";
  return waits ? "Total sent" : "Total paid";
}

/** 1-based payment round that processed each entry; entries never paid are absent. */
export function roundByEntry(receipts: Receipt[]): Map<number, number> {
  const map = new Map<number, number>();
  receipts.forEach((receipt, i) => {
    for (const payout of receipt.payouts) {
      if (!map.has(payout.entryIndex)) map.set(payout.entryIndex, i + 1);
    }
  });
  return map;
}

/** Entries ordered by payment round (earliest first), then index; unpaid entries last. */
export function entriesByRound(run: Pick<Run, "entries" | "receipts">): Array<{ entry: Entry; round: number | null }> {
  const rounds = roundByEntry(run.receipts);
  return run.entries
    .map((entry) => ({ entry, round: rounds.get(entry.index) ?? null }))
    .sort((a, b) => {
      const ra = a.round ?? Number.POSITIVE_INFINITY;
      const rb = b.round ?? Number.POSITIVE_INFINITY;
      return ra !== rb ? ra - rb : a.entry.index - b.entry.index;
    });
}

/**
 * Payment transaction for round `round` (1-based) when this browser knows it.
 * Hashes are not stored on-chain with the receipt: the per-round list is only
 * trusted when it lines up with the number of on-chain rounds; a single-round
 * run may also use the deployment-supplied hash. Otherwise: undefined.
 */
export function roundTx(txs: Pick<RunTxs, "pay" | "pays">, round: number, totalRounds: number): string | undefined {
  if (txs.pays.length === totalRounds) return txs.pays[round - 1];
  if (totalRounds === 1) return txs.pay;
  return undefined;
}

/** The transaction that put this prize where it is now, when it is known. */
export function entryTx(entry: Entry, txs: Pick<RunTxs, "pay" | "pays" | "claims" | "reclaims">, round: number | null, totalRounds: number): string | undefined {
  if (entry.status === "claimed") return txs.claims[String(entry.index)];
  if (entry.status === "reclaimed") return txs.reclaims[String(entry.index)];
  if (entry.status === "pending" || round === null) return undefined;
  return roundTx(txs, round, totalRounds);
}

/** Aggregates across all rounds for the header line. */
export function totalsAcrossRounds(receipts: Receipt[]): { usdCents: bigint; stroops: bigint } {
  return receipts.reduce(
    (acc, r) => ({ usdCents: acc.usdCents + r.paidUsdCents, stroops: acc.stroops + r.paidStroops }),
    { usdCents: 0n, stroops: 0n },
  );
}

/** "Round 1", "Round 2"… */
export function roundLabel(round: number): string {
  return `Round ${round}`;
}
