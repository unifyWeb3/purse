import { describe, expect, it } from "vitest";
import type { Entry, Run } from "@purse/client";
import { sharedFigures, sidesFacts, winnerSentence } from "./twoSides";

const entry = (index: number, over: Partial<Entry> = {}): Entry => ({
  index, label: `W${index}`, usdCents: 5000n, destination: { kind: "wallet", address: "G" }, deadline: 0, status: "paid", stroops: 500_0000000n, claimedAt: 0, claimTo: null, ...over,
});
const claim = (index: number, over: Partial<Entry> = {}) => entry(index, { usdCents: 3000n, stroops: 300_0000000n, destination: { kind: "claim", pubkeyHex: "ab" }, deadline: 4_000_000_000, status: "held", ...over });
const rate = { medianPrice: 10_000_000_000_000n, observedAt: 1_798_318_800 } as never;
const run = (entries: Entry[], paid = true): Run => ({
  id: 1n, organizer: "G", name: "Spring", createdAt: 1, totalUsdCents: 8000n, status: "paid", entries, refusals: [], receipt: null,
  receipts: paid ? [{ rate, payouts: entries.map((e) => ({ entryIndex: e.index, usdCents: e.usdCents, stroops: e.stroops, status: "paid" as const })), paidUsdCents: 8000n, paidStroops: 800_0000000n }] : [],
}) as unknown as Run;

describe("which prize the front page shows", () => {
  it("prefers a prize with a claim link, because its two sides differ most", () => {
    expect(sidesFacts(run([entry(0), claim(1)]))?.entry.index).toBe(1);
  });
  it("prefers one still waiting over one already claimed", () => {
    expect(sidesFacts(run([claim(0, { status: "claimed" }), claim(1)]))?.entry.index).toBe(1);
  });
  it("falls back to a wallet prize, and to nothing when nothing was paid", () => {
    expect(sidesFacts(run([entry(0), entry(1)]))?.entry.index).toBe(0);
    expect(sidesFacts(run([entry(0)], false))).toBeNull();
  });
  it("carries the whole payment, for what left the wallet", () => {
    const f = sidesFacts(run([entry(0), claim(1)]))!;
    expect(f.paidStroops).toBe(800_0000000n);
    expect(f.winners).toBe(2);
  });
});

describe("the figures both sides share", () => {
  it("are worded once", () => {
    const f = sharedFigures(sidesFacts(run([claim(0)]))!);
    expect(f).toMatchObject({ usd: "$30.00", xlm: "300.0000000 XLM", rate: "$0.100000" });
  });
});

describe("what the winner is told", () => {
  it("says a held prize waits, until when", () => {
    expect(winnerSentence(claim(0), 1)).toMatch(/waiting for you until/);
  });
  it("says when time ran out", () => {
    expect(winnerSentence(claim(0, { deadline: 5 }), 10)).toMatch(/ran out/);
  });
  it("covers every state", () => {
    for (const status of ["claimed", "reclaimed", "paid", "pending"] as const) expect(winnerSentence(entry(0, { status }), 1)).not.toBe("");
  });
});
