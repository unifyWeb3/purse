import { describe, expect, it } from "vitest";
import type { Run } from "@purse/client";
import recorded from "./fixtures/run1001.json";
import { bandPoint, sealBands, sealBytes, sealText } from "./seal";
import { tamperedCopy } from "./verifyReceipt";

const big = (v: unknown) => BigInt(v as string);
/** Run 1001 as the contract returned it on 28 December 2026. */
const run = {
  ...recorded,
  id: big(recorded.id),
  entries: recorded.entries.map((e) => ({ ...e, usdCents: big(e.usdCents), stroops: big(e.stroops) })),
  receipts: recorded.receipts.map((r) => ({
    ...r,
    paidStroops: big(r.paidStroops),
    payouts: r.payouts.map((p) => ({ ...p, usdCents: big(p.usdCents), stroops: big(p.stroops) })),
  })),
} as unknown as Run;
const hex = (r: Run) => Buffer.from(sealBytes(r)).toString("hex");
const drawing = (r: Run) => JSON.stringify(sealBands(sealBytes(r)));

describe("a receipt's seal", () => {
  // Someone may have kept a picture of a receipt. The same receipt has to look the same next year.
  it("never changes for a recorded receipt", () => {
    expect(hex(run)).toBe("e63276e7f376ba56c4d72bf637312c654d590394de373a0a63cdb4f9de884b2d");
  });

  it("stays the same when a winner claims, because the payment stays the same", () => {
    const claimed = { ...run, entries: run.entries.map((e) => (e.status === "held" ? { ...e, status: "claimed" as const, claimedAt: 1, claimTo: "C" } : e)) };
    expect(hex(claimed)).toBe(hex(run));
  });

  it("is another drawing after any change to a figure, a name or a destination", () => {
    const first = run.receipts[0];
    const withRate = (rate: object) => ({ ...run, receipts: [{ ...first, rate: { ...first.rate, ...rate } }, ...run.receipts.slice(1)] });
    const changed: Run[] = [
      tamperedCopy(run, 1n), // one stroop, the smallest amount there is
      withRate({ reflectorPrice: String(big(first.rate.reflectorPrice) + 1n) }) as Run,
      withRate({ observedAt: first.rate.observedAt + 1 }) as Run,
      { ...run, name: `${run.name}.` },
      { ...run, organizer: run.organizer.replace("G", "C") },
      { ...run, entries: run.entries.map((e, i) => (i === 0 ? { ...e, label: "Ada P." } : e)) },
      { ...run, entries: run.entries.map((e, i) => (i === 0 ? { ...e, destination: { kind: "wallet" as const, address: "GX" } } : e)) },
      { ...run, receipts: run.receipts.slice(0, 1) },
    ];
    expect(new Set([run, ...changed].map(drawing)).size).toBe(changed.length + 1);
  });

  it("says what it was drawn from", () => {
    expect(sealText(run)).toMatch(/^purse seal 1\nrun 1001\nby G/);
    expect(sealText(run)).toContain("total ");
  });

  it("stays inside its circle and closes every line", () => {
    for (let i = 0; i < 200; i++) {
      for (const band of sealBands(sealBytes(tamperedCopy(run, BigInt(i))))) {
        for (let s = 0; s <= 60; s++) expect(Math.hypot(...bandPoint(band, i % band.strands, s / 60))).toBeLessThanOrEqual(1.0001);
        expect(bandPoint(band, 0, 0)[0]).toBeCloseTo(bandPoint(band, 0, 1)[0], 9);
        expect(bandPoint(band, 0, 0)[1]).toBeCloseTo(bandPoint(band, 0, 1)[1], 9);
      }
    }
  });
});
