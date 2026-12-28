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
    paidUsdCents: big(r.paidUsdCents),
    payouts: r.payouts.map((p) => ({ ...p, usdCents: big(p.usdCents), stroops: big(p.stroops) })),
  })),
} as unknown as Run;
const hex = (r: Run) => Buffer.from(sealBytes(r)).toString("hex");
const drawing = (r: Run) => JSON.stringify(sealBands(sealBytes(r)));

describe("a receipt's seal", () => {
  // Someone may have kept a picture of a receipt. The same receipt has to look the same next year.
  it("never changes for a recorded receipt", () => {
    expect(hex(run)).toBe("de395ec24ed146651479d738af586e391f542f0a1c9a88495fc919bffcc2ea3d");
  });

  it("stays the same when a winner claims, because the payment stays the same", () => {
    const claimed = { ...run, entries: run.entries.map((e) => (e.status === "held" ? { ...e, status: "claimed" as const, claimedAt: 1, claimTo: "C" } : e)) };
    expect(hex(claimed)).toBe(hex(run));
  });

  it("says nothing about a winner who hasn't been paid", () => {
    const waiting = { ...run.entries[0], index: 9, label: "Later", status: "pending" as const, stroops: 0n };
    expect(hex({ ...run, entries: [...run.entries, waiting] })).toBe(hex(run));
  });

  it("is another drawing after any change to what was paid, or to the rate and limits it was paid at", () => {
    const first = run.receipts[0];
    const withRate = (rate: object) => ({ ...run, receipts: [{ ...first, rate: { ...first.rate, ...rate } }, ...run.receipts.slice(1)] });
    const changed: Run[] = [
      tamperedCopy(run, 1n), // one stroop, the smallest amount there is
      withRate({ reflectorPrice: String(big(first.rate.reflectorPrice) + 1n) }) as Run,
      withRate({ observedAt: first.rate.observedAt + 1 }) as Run,
      withRate({ reflectorMaxAge: first.rate.reflectorMaxAge + 1 }) as Run,
      withRate({ redstoneMaxAge: first.rate.redstoneMaxAge + 1 }) as Run,
      withRate({ divergenceBps: first.rate.divergenceBps + 1 }) as Run,
      withRate({ maxDivergenceBps: first.rate.maxDivergenceBps + 1 }) as Run,
      { ...run, entries: run.entries.map((e) => (e.destination.kind === "claim" ? { ...e, deadline: e.deadline + 1 } : e)) },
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
