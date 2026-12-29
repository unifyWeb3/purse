import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import type { Run } from "@purse/client";
import { quoteStroops } from "./format";
import { sealText } from "./seal";
import { hasRoomForClaims, tamperedCopy, verifyReceipt } from "./verifyReceipt";

const oracles = { reflector: "R", redstone: "S", limits: { reflectorMaxAgeSec: 900, redstoneMaxAgeSec: 21_600, maxDivergenceBps: 200 } };
type Checked = Pick<Run, "receipts" | "entries" | "totalUsdCents">;
const rate = {
  reflector: "R", redstone: "S", reflectorPrice: 11_216_268_000_000n, redstonePrice: 11_247_650_000_000n,
  reflectorTs: 1_000, redstoneTs: 500, medianPrice: 11_231_959_000_000n, divergenceBps: 27,
  reflectorMaxAge: 900, redstoneMaxAge: 21_600, maxDivergenceBps: 200, observedAt: 1_100,
};
const a = quoteStroops(5000n, rate.medianPrice);
const b = quoteStroops(3000n, rate.medianPrice);

function run(over: Partial<typeof rate> = {}, paidStroops = a + b): Checked {
  return {
    totalUsdCents: 8000n,
    entries: [
      { index: 0, label: "Ada", usdCents: 5000n, stroops: a, status: "paid", deadline: 0, destination: { kind: "wallet", address: "GA" } },
      { index: 1, label: "Bo", usdCents: 3000n, stroops: b, status: "held", deadline: 9, destination: { kind: "claim", pubkeyHex: "ab" } },
    ],
    receipts: [{
      rate: { ...rate, ...over }, paidUsdCents: 8000n, paidStroops,
      payouts: [
        { entryIndex: 0, usdCents: 5000n, stroops: a, status: "paid" },
        { entryIndex: 1, usdCents: 3000n, stroops: b, status: "held" },
      ],
    }],
  } as unknown as Checked;
}
const failing = (r: Checked) => verifyReceipt(r, oracles).filter((c) => !c.ok).map((c) => c.label);

describe("verifyReceipt", () => {
  it("passes a correct receipt", () => {
    expect(verifyReceipt(run(), oracles)).toHaveLength(10);
    expect(failing(run())).toEqual([]);
  });

  // The security review of 27 December 2026 made such runs, one with a long label and one with many
  // short winners: held on the receipt, impossible to claim.
  it("fails when the stored run has no room left for a waiting prize to be claimed", () => {
    const label = "the stored run has room for every waiting prize to be claimed";
    const at = (bytes: number) => verifyReceipt(run(), oracles, bytes).find((c) => c.label === label)?.ok;
    expect(at(19_200)).toBe(true); // 50 winners
    expect(at(65_536 - 136)).toBe(true);
    expect(at(65_536 - 135)).toBe(false);
    const claimed = run();
    claimed.entries[1].status = "claimed";
    expect(verifyReceipt(claimed, oracles, 65_536)).toHaveLength(10); // nothing left to claim
  });

  it("fails an altered amount, even by one stroop", () => {
    expect(failing(tamperedCopy(run(), 1n))).toEqual([
      "every winner's XLM is their dollars at that rate",
      "the payouts match the winners on the list",
      "the totals are the sums of the payouts",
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

  // A judge changed one number at a time on 28 December 2026, and nine of eleven copies still passed.
  it("leaves no figure on the receipt that neither a check nor the seal would notice", () => {
    const whole = { id: 1n, organizer: "G", name: "Run", ...run() } as unknown as Run;
    const edits: Array<[string, "check" | "seal", (r: Run) => void]> = [
      ["Reflector's price", "check", (r) => (r.receipts[0].rate.reflectorPrice *= 2n)],
      ["RedStone's price", "check", (r) => (r.receipts[0].rate.redstonePrice *= 2n)],
      ["the last digit of a price", "seal", (r) => (r.receipts[0].rate.reflectorPrice += 1n)],
      ["the midpoint", "check", (r) => (r.receipts[0].rate.medianPrice += 1n)],
      ["how far apart they were", "check", (r) => (r.receipts[0].rate.divergenceBps = 0)],
      ["Reflector's age limit", "check", (r) => (r.receipts[0].rate.reflectorMaxAge = 9_000)],
      ["RedStone's age limit", "check", (r) => (r.receipts[0].rate.redstoneMaxAge = 86_400)],
      ["the limit between them", "check", (r) => (r.receipts[0].rate.maxDivergenceBps = 500)],
      ["the time of a price", "seal", (r) => (r.receipts[0].rate.redstoneTs += 60)],
      ["the time of the payment", "seal", (r) => (r.receipts[0].rate.observedAt += 60)],
      ["a winner's dollars", "check", (r) => (r.receipts[0].payouts[0].usdCents += 1n)],
      ["a winner's XLM", "check", (r) => (r.receipts[0].payouts[0].stroops += 1n)],
      ["the dollars paid", "check", (r) => (r.receipts[0].paidUsdCents *= 10n)],
      ["the XLM paid", "check", (r) => (r.receipts[0].paidStroops += 1n)],
      ["the run's total", "check", (r) => (r.totalUsdCents += 100n)],
      ["a prize on the list", "check", (r) => (r.entries[0].usdCents += 1n)],
    ];
    for (const [what, by, edit] of edits) {
      const copy = structuredClone(whole);
      edit(copy);
      expect(`${what}: ${failing(copy).length > 0 ? "check" : sealText(copy) !== sealText(whole) ? "seal" : "nothing"}`).toBe(`${what}: ${by}`);
    }
  });

  it("accepts ages exactly at the limit", () => {
    expect(failing(run({ reflectorTs: 200 }))).toEqual([]);
  });

  it("fails a total that is not the sum, and money that does not add up", () => {
    expect(failing(run({}, a + b + 1n))).toEqual(["the totals are the sums of the payouts", "XLM sent = paid + held + returned"]);
  });

  it("has nothing to check before a payment", () => {
    expect(verifyReceipt({ receipts: [], entries: [], totalUsdCents: 0n }, oracles)).toEqual([]);
  });
});

describe("room for claims", () => {
  // Measured from the contract's Entry as XDR: what a claim adds is the largest case, a G account.
  const sym = (s: string) => xdr.ScVal.scvSymbol(s);
  const entry = (status: string, claimedAt: bigint, claimTo: xdr.ScVal) =>
    xdr.ScVal.scvMap(
      Object.entries({ claim_to: claimTo, claimed_at: nativeToScVal(claimedAt, { type: "u64" }), status: xdr.ScVal.scvVec([sym(status)]) }).map(([k, val]) => new xdr.ScMapEntry({ key: sym(k), val })),
    );
  it("a claim adds 44 bytes at most", () => {
    const grown = entry("Claimed", 1_798_318_900n, new Address(Keypair.random().publicKey()).toScVal()).toXDR().length - entry("Held", 0n, xdr.ScVal.scvVoid()).toXDR().length;
    expect(grown).toBe(44);
  });
  it("counts 44 bytes for each waiting prize", () => {
    const run = { entries: [{ status: "held" }, { status: "held" }] } as unknown as Pick<Run, "entries">;
    // 92 header + 2 * 44 = 180.
    expect(hasRoomForClaims(run, 65_536 - 180)).toBe(true);
    expect(hasRoomForClaims(run, 65_536 - 179)).toBe(false);
  });
});
