import type { Entry } from "@purse/client";
import { MAX_WINNERS_PER_ROUND } from "../constants";
import { quoteStroops } from "./format";

export interface PaySummary {
  /** Winners in the next payment, in USD and at the live midpoint. */
  winners: number;
  cents: bigint;
  /** Sum of each winner's own rounded-down amount, exactly as the contract adds them. Null without a live price. */
  stroops: bigint | null;
  /** Winners held in the contract for a claim link, and their dollars, out of the numbers above. */
  claims: number;
  claimCents: bigint;
  /** Ready winners who don't fit in this payment. */
  later: number;
  /** This payment and those after it, for the winners that are ready now. */
  round: number;
  rounds: number;
  leftOut: { label: string; cents: bigint }[];
}

export function paySummary(ready: Entry[], leftOut: Entry[], median: bigint | null, roundsDone: number): PaySummary {
  const now = ready.slice(0, MAX_WINNERS_PER_ROUND);
  const claims = now.filter((e) => e.destination.kind === "claim");
  const cents = (entries: Entry[]) => entries.reduce((a, e) => a + e.usdCents, 0n);
  return {
    winners: now.length,
    cents: cents(now),
    stroops: median === null ? null : now.reduce((a, e) => a + quoteStroops(e.usdCents, median), 0n),
    claims: claims.length,
    claimCents: cents(claims),
    later: ready.length - now.length,
    round: roundsDone + 1,
    rounds: roundsDone + Math.max(1, Math.ceil(ready.length / MAX_WINNERS_PER_ROUND)),
    leftOut: leftOut.map((e) => ({ label: e.label, cents: e.usdCents })),
  };
}

export interface PayState {
  checking: boolean;
  ready: number;
  blocked: number;
  errored: number;
  price: "loading" | "unavailable" | "refused" | "fresh";
  wallet: "none" | "other" | "organizer" | "demo";
  linksMissing: boolean;
  linksUnsaved: boolean;
  /** XLM the wallet can spend and the payment needs; null when unknown. */
  spendable: bigint | null;
  needed: bigint | null;
}

/** Why paying isn't possible yet, in the order someone would fix it. Null means it is. */
export function payBlocker(s: PayState): string | null {
  if (s.checking) return "Checking every address first.";
  if (s.ready === 0) {
    if (s.errored > 0) return "The address check got no answer, so nobody is marked ready. Go back to the address check and try again.";
    return s.blocked > 0 ? "Every winner left is blocked. Fix an address to pay them." : "There is nobody to pay.";
  }
  if (s.price === "loading") return "Reading the two prices.";
  if (s.price === "unavailable") return "The prices can't be read right now. Check them again in a moment.";
  if (s.price === "refused") return "The two prices are outside the limits, so the contract would refuse. Check them again in a moment.";
  if (s.wallet === "none") return "Connect the organizer wallet to pay.";
  if (s.wallet === "other") return "The connected wallet didn't create this run.";
  if (s.spendable !== null && s.needed !== null && s.spendable < s.needed) return "The wallet doesn't hold enough XLM for this payment.";
  if (s.linksMissing) return "This tab doesn't have every claim link. Paste the ones you saved, or make new ones.";
  if (s.linksUnsaved) return "Save the claim links and tick the box.";
  return null;
}
