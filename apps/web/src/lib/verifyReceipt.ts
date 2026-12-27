import type { Run } from "@purse/client";
import { computeConservation } from "./conservation";
import { quoteStroops } from "./format";

export interface ReceiptCheck {
  label: string;
  ok: boolean;
}

/**
 * A run is one ledger entry of at most 65,536 bytes, and a claim adds a little to it. The contract
 * doesn't limit names, so an organizer who goes around the app could save one so long that a held
 * prize can never be claimed, only taken back. The app can't write more text than this: a name of
 * 100 characters and 50 labels of 200, at up to three bytes each.
 */
const MAX_TEXT_BYTES = (100 + 50 * 200) * 3;
const textBytes = (run: Pick<Run, "name" | "entries">) => new TextEncoder().encode(run.name + run.entries.map((e) => e.label).join("")).length;

/**
 * Recompute a run's receipt from the raw values the contract stored, using the
 * contract's own integer rules. This proves the record is internally right: the
 * amounts follow from the two prices, and both prices were inside the limits. It
 * does not prove the oracles themselves reported a fair price.
 */
export function verifyReceipt(run: Pick<Run, "name" | "receipts" | "entries">, oracles: { reflector: string; redstone: string }): ReceiptCheck[] {
  const checks: ReceiptCheck[] = [];
  run.receipts.forEach((receipt, i) => {
    const r = receipt.rate;
    const at = run.receipts.length > 1 ? `Round ${i + 1}: ` : "";
    const add = (label: string, ok: boolean) => checks.push({ label: at + label, ok });

    add("the prices came from the Reflector and RedStone contracts", r.reflector === oracles.reflector && r.redstone === oracles.redstone);
    const fresh = (ts: number, maxAge: number) => ts <= r.observedAt && r.observedAt - ts <= maxAge;
    add("both prices were recent enough", fresh(r.reflectorTs, r.reflectorMaxAge) && fresh(r.redstoneTs, r.redstoneMaxAge));

    const midpoint = (r.reflectorPrice + r.redstonePrice) / 2n;
    const diff = r.reflectorPrice > r.redstonePrice ? r.reflectorPrice - r.redstonePrice : r.redstonePrice - r.reflectorPrice;
    add("the two prices were close enough", midpoint > 0n && diff * 10_000n <= midpoint * BigInt(r.maxDivergenceBps));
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
    add("the total is the sum of the payouts", receipt.payouts.reduce((sum, p) => sum + p.stroops, 0n) === receipt.paidStroops);
  });
  if (run.receipts.length > 0) {
    checks.push({ label: "XLM sent = paid + held + returned", ok: computeConservation(run).state === "balanced" });
  }
  if (run.entries.some((e) => e.status === "held")) {
    checks.push({ label: "nothing in the run is long enough to stop a prize from being claimed", ok: textBytes(run) <= MAX_TEXT_BYTES });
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
