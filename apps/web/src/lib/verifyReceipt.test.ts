import { describe, expect, it } from "vitest";
import type { Run } from "@purse/client";
import { quoteStroops } from "./format";
import { tamperedCopy, verifyReceipt } from "./verifyReceipt";

const oracles = { reflector: "R", redstone: "S" };
const rate = {
  reflector: "R", redstone: "S", reflectorPrice: 11_216_268_000_000n, redstonePrice: 11_247_650_000_000n,
  reflectorTs: 1_000, redstoneTs: 500, medianPrice: 11_231_959_000_000n, divergenceBps: 27,
  reflectorMaxAge: 900, redstoneMaxAge: 21_600, maxDivergenceBps: 200, observedAt: 1_100,
};
const a = quoteStroops(5000n, rate.medianPrice);
const b = quoteStroops(3000n, rate.medianPrice);

function run(over: Partial<typeof rate> = {}, paidStroops = a + b): Pick<Run, "name" | "receipts" | "entries"> {
  return {
    name: "Spring prizes",
    entries: [
      { index: 0, label: "Ada", usdCents: 5000n, stroops: a, status: "paid" },
      { index: 1, label: "Bo", usdCents: 3000n, stroops: b, status: "held" },
    ],
    receipts: [{
      rate: { ...rate, ...over }, paidUsdCents: 8000n, paidStroops,
      payouts: [
        { entryIndex: 0, usdCents: 5000n, stroops: a, status: "paid" },
        { entryIndex: 1, usdCents: 3000n, stroops: b, status: "held" },
      ],
    }],
  } as unknown as Pick<Run, "name" | "receipts" | "entries">;
}
const failing = (r: Pick<Run, "name" | "receipts" | "entries">) => verifyReceipt(r, oracles).filter((c) => !c.ok).map((c) => c.label);

describe("verifyReceipt", () => {
  it("passes a correct receipt", () => {
    expect(verifyReceipt(run(), oracles)).toHaveLength(9);
    expect(failing(run())).toEqual([]);
  });

  // The security review of 27 December 2026 made such a run: held on the receipt, impossible to claim.
  it("warns about a held prize in a run padded until a claim no longer fits", () => {
    const padded = run();
    padded.entries[0].label = "x".repeat(63_660);
    expect(failing(padded)).toEqual(["nothing in the run is long enough to stop a prize from being claimed"]);
    padded.entries[1].status = "claimed";
    expect(failing(padded)).toEqual([]);
    const fullest = run();
    fullest.name = "€".repeat(100);
    fullest.entries[0].label = "€".repeat(49 * 200);
    expect(failing(fullest)).toEqual([]);
  });

  it("fails an altered amount, even by one stroop", () => {
    expect(failing(tamperedCopy(run(), 1n))).toEqual([
      "every winner's XLM is their dollars at that rate",
      "the payouts match the winners on the list",
      "the total is the sum of the payouts",
    ]);
  });

  it.each([
    ["a stale price", { reflectorTs: 199 }, "both prices were recent enough"],
    ["a price from the future", { redstoneTs: 1_101 }, "both prices were recent enough"],
    ["another oracle", { redstone: "X" }, "the prices came from the Reflector and RedStone contracts"],
    ["a different rate", { medianPrice: rate.medianPrice + 1n }, "the rate is the midpoint of the two prices"],
    ["prices too far apart for the limit", { maxDivergenceBps: 27 }, "the two prices were close enough"],
  ])("fails %s", (_name, over, label) => {
    expect(failing(run(over))).toContain(label);
  });

  it("accepts ages exactly at the limit", () => {
    expect(failing(run({ reflectorTs: 200 }))).toEqual([]);
  });

  it("fails a total that is not the sum, and money that does not add up", () => {
    expect(failing(run({}, a + b + 1n))).toEqual(["the total is the sum of the payouts", "XLM sent = paid + held + returned"]);
  });

  it("has nothing to check before a payment", () => {
    expect(verifyReceipt({ name: "", receipts: [], entries: [] }, oracles)).toEqual([]);
  });
});
