import type { Run } from "@purse/client";
import { computeConservation } from "./conservation";
import { quoteStroops } from "./format";

export interface ReceiptCheck {
  label: string;
  ok: boolean;
}

/** Where prices should come from and the limits Purse normally pays under. */
export interface Usual {
  reflector: string;
  redstone: string;
  limits: { reflectorMaxAgeSec: number; redstoneMaxAgeSec: number; maxDivergenceBps: number };
}

/**
 * A ledger entry's hard limit, what one claim adds to a run, and the entry's own header. Measured with the SDK:
 * a claim turns Held into Claimed (+4), None into the claimer's address (+40 for a G account) and sets
 * claimed_at (same size), so 44 at most. The header is 92. The stored size already holds it; counting it again is a margin.
 */
const MAX_ENTRY_BYTES = 65_536;
const CLAIM_BYTES = 44;
const HEADER_BYTES = 92;

/**
 * Can every held prize still be claimed? A run is one ledger entry, and the contract doesn't limit
 * how much is in it. The app stays far below the limit, but an organizer who goes around it could
 * fill a run until a claim no longer fits, and take the prize back after the deadline.
 */
export function hasRoomForClaims(run: Pick<Run, "entries">, storedBytes: number): boolean {
  const held = run.entries.filter((e) => e.status === "held").length;
  return held === 0 || storedBytes + HEADER_BYTES + held * CLAIM_BYTES <= MAX_ENTRY_BYTES;
}

/**
 * Recompute a run's receipt from the raw values the contract stored, using the
 * contract's own integer rules. This proves the record is internally right: the
 * amounts follow from the two prices, and both prices were inside the limits. It
 * does not prove the oracles themselves reported a fair price. Times and single prices can't be
 * recomputed from anything else; an edit there shows in the seal, which is drawn from every figure. `storedBytes` is the run's size on the
 * network, once it is known.
 */
export function verifyReceipt(run: Pick<Run, "receipts" | "entries" | "totalUsdCents">, usual: Usual, storedBytes?: number): ReceiptCheck[] {
  const checks: ReceiptCheck[] = [];
  run.receipts.forEach((receipt, i) => {
    const r = receipt.rate;
    const at = run.receipts.length > 1 ? `Round ${i + 1}: ` : "";
    const add = (label: string, ok: boolean) => checks.push({ label: at + label, ok });

    add("the prices came from the Reflector and RedStone contracts", r.reflector === usual.reflector && r.redstone === usual.redstone);
    add("the limits were the usual ones", r.reflectorMaxAge === usual.limits.reflectorMaxAgeSec && r.redstoneMaxAge === usual.limits.redstoneMaxAgeSec && r.maxDivergenceBps === usual.limits.maxDivergenceBps);
    const fresh = (ts: number, maxAge: number) => ts <= r.observedAt && r.observedAt - ts <= maxAge;
    add("both prices were recent enough", fresh(r.reflectorTs, r.reflectorMaxAge) && fresh(r.redstoneTs, r.redstoneMaxAge));

    const midpoint = (r.reflectorPrice + r.redstonePrice) / 2n;
    const diff = r.reflectorPrice > r.redstonePrice ? r.reflectorPrice - r.redstonePrice : r.redstonePrice - r.reflectorPrice;
    add("the two prices were close enough", midpoint > 0n && diff * 10_000n <= midpoint * BigInt(r.maxDivergenceBps) && (diff * 10_000n) / midpoint === BigInt(r.divergenceBps));
    add("the rate is the midpoint of the two prices", midpoint > 0n && midpoint === r.medianPrice);

    add(
      "every winner's XLM is their dollars at that rate",
      midpoint > 0n && receipt.payouts.every((p) => p.stroops === quoteStroops(p.usdCents, midpoint)),
    );
    add(
      "the payouts match the winners on the list",
      receipt.payouts.every((p) => {
        const entry = run.entries.find((e) => e.index === p.entryIndex);
        return entry !== undefined && entry.usdCents === p.usdCents && entry.stroops === p.stroops;
      }),
    );
    add(
      "the totals are the sums of the payouts",
      receipt.payouts.reduce((sum, p) => sum + p.stroops, 0n) === receipt.paidStroops && receipt.payouts.reduce((sum, p) => sum + p.usdCents, 0n) === receipt.paidUsdCents,
    );
  });
  if (run.receipts.length > 0) {
    checks.push({ label: "XLM sent = paid + held + returned", ok: computeConservation(run).state === "balanced" });
    checks.push({ label: "the run's total is the sum of its prizes", ok: run.entries.reduce((sum, e) => sum + e.usdCents, 0n) === run.totalUsdCents });
  }
  if (storedBytes !== undefined && run.entries.some((e) => e.status === "held")) {
    checks.push({ label: "the stored run has room for every waiting prize to be claimed", ok: hasRoomForClaims(run, storedBytes) });
  }
  return checks;
}

/** A copy of the run where the first payout was raised by `stroops`, to show the check catching it. */
export function tamperedCopy<T extends Pick<Run, "receipts" | "entries">>(run: T, stroops: bigint): T {
  return {
    ...run,
    receipts: run.receipts.map((receipt, i) =>
      i !== 0 ? receipt : { ...receipt, payouts: receipt.payouts.map((p, j) => (j === 0 ? { ...p, stroops: p.stroops + stroops } : p)) },
    ),
  };
}
