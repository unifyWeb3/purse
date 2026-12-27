import type { Entry, Receipt } from "@purse/client";
import { formatXlm } from "./format";

/**
 * Conservation of funds for a run, computed only from on-chain data:
 *
 *   funded   = sum of `paidStroops` over every payment round's receipt
 *   paid     = entries Paid or Claimed (XLM that left the contract to a winner)
 *   held     = entries Held (XLM still inside the contract waiting for a claim)
 *   returned = entries Reclaimed (XLM sent back to the organizer after a deadline)
 *
 * The run is balanced when funded === paid + held + returned. Entries still
 * Pending carry no XLM and are ignored. All amounts are integer stroops.
 */
export interface Conservation {
  /** "empty": nothing funded and nothing recorded; "balanced"/"mismatch" otherwise. */
  state: "empty" | "balanced" | "mismatch";
  fundedStroops: bigint;
  paidStroops: bigint;
  heldStroops: bigint;
  returnedStroops: bigint;
  /** funded - (paid + held + returned); zero when balanced. */
  differenceStroops: bigint;
}

export function computeConservation(run: { receipts: Receipt[]; entries: Entry[] }): Conservation {
  const fundedStroops = run.receipts.reduce((sum, r) => sum + r.paidStroops, 0n);
  let paidStroops = 0n;
  let heldStroops = 0n;
  let returnedStroops = 0n;
  for (const entry of run.entries) {
    switch (entry.status) {
      case "paid":
      case "claimed":
        paidStroops += entry.stroops;
        break;
      case "held":
        heldStroops += entry.stroops;
        break;
      case "reclaimed":
        returnedStroops += entry.stroops;
        break;
      case "pending":
        break;
    }
  }
  const accounted = paidStroops + heldStroops + returnedStroops;
  const differenceStroops = fundedStroops - accounted;
  const state =
    run.receipts.length === 0 && accounted === 0n && fundedStroops === 0n
      ? "empty"
      : differenceStroops === 0n
        ? "balanced"
        : "mismatch";
  return { state, fundedStroops, paidStroops, heldStroops, returnedStroops, differenceStroops };
}

/** The plain-words conservation sentence (without the check mark). Parts that are zero are left out. */
export function conservationText(c: Conservation): string {
  if (c.state === "empty") return "Nothing funded yet.";
  const parts = (
    [
      ["paid", c.paidStroops],
      ["held for claims", c.heldStroops],
      ["returned", c.returnedStroops],
    ] as const
  ).filter(([, stroops]) => stroops > 0n);
  return `Sent ${formatXlm(c.fundedStroops)} XLM = ${parts.map(([word, stroops]) => `${word} ${formatXlm(stroops)}`).join(" + ") || "nothing recorded"}`;
}

/** USD of a run by where the money is now, from live entry status (a claimed prize is paid, not held). */
export function usdByOutcome(entries: Entry[]): { paid: bigint; held: bigint; returned: bigint } {
  const out = { paid: 0n, held: 0n, returned: 0n };
  for (const e of entries) {
    if (e.status === "paid" || e.status === "claimed") out.paid += e.usdCents;
    else if (e.status === "held") out.held += e.usdCents;
    else if (e.status === "reclaimed") out.returned += e.usdCents;
  }
  return out;
}
