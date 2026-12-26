import { describe, expect, it, vi } from "vitest";

const { hash } = vi.hoisted(() => ({ hash: (c: string) => c.repeat(64) }));

vi.mock("../deployment", () => ({
  deployment: {
    sampleWinners: { exchangeBlocked: "GA3NTBDIKQVDDM6ZDKJLGXJFESWJ636AGRIW34RH5WL24LUMX3YASKX2" },
    txs: {
      "1": { create: hash("a"), pay: hash("b"), setDestination: hash("c"), pay2: hash("d") },
      "2": { create: hash("e"), pay: hash("f") },
    },
  },
}));

import { getRunTxs } from "./runTxs";

describe("getRunTxs deployment rounds", () => {
  it("reads pay, pay2 as ordered per-round hashes", () => {
    expect(getRunTxs(1).pays).toEqual([hash("b"), hash("d")]);
  });
  it("single pay gives one round", () => {
    expect(getRunTxs(2).pays).toEqual([hash("f")]);
  });
  it("shows which blocked address was fixed, and only on that run", () => {
    expect(getRunTxs(1).fixes).toEqual({ "1": { tx: hash("c"), wasListedAs: expect.stringMatching(/bitstamp/i) } });
    expect(getRunTxs(2).fixes).toEqual({});
  });
  it("unknown run has no rounds", () => {
    expect(getRunTxs(99).pays).toEqual([]);
  });
});
