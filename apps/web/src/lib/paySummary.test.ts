import { describe, expect, it, vi } from "vitest";
import type { Entry } from "@purse/client";
import { quoteStroops } from "./format";
import { payBlocker, paySummary, type PayState } from "./paySummary";
import { walletFunds } from "./walletFunds";

const entry = (index: number, usdCents: bigint, kind = "wallet") => ({ index, label: `W${index}`, usdCents, destination: { kind }, status: "pending" }) as unknown as Entry;
const median = 11_518_632_556_457n;

describe("paySummary", () => {
  it("adds up each winner's own rounded amount, like the contract", () => {
    const list = Array.from({ length: 7 }, (_, i) => entry(i, 333n));
    const s = paySummary(list, [entry(9, 2000n)], median, 0);
    expect(s.stroops).toBe(quoteStroops(333n, median) * 7n);
    expect(s).toMatchObject({ winners: 7, cents: 2331n, later: 0, round: 1, rounds: 1, leftOut: [{ label: "W9", cents: 2000n }] });
  });

  it("counts the payments a long list takes, before and after the first", () => {
    const list = Array.from({ length: 45 }, (_, i) => entry(i, 100n, i < 3 ? "claim" : "wallet"));
    expect(paySummary(list, [], median, 0)).toMatchObject({ winners: 20, claims: 3, later: 25, round: 1, rounds: 3 });
    expect(paySummary(list.slice(20), [], median, 1)).toMatchObject({ winners: 20, later: 5, round: 2, rounds: 3 });
    expect(paySummary(list.slice(40), [], median, 2)).toMatchObject({ winners: 5, later: 0, round: 3, rounds: 3 });
  });

  it("shows no XLM without a live price", () => {
    expect(paySummary([entry(0, 100n)], [], null, 0).stroops).toBeNull();
  });
});

describe("payBlocker", () => {
  const ok: PayState = { checking: false, ready: 2, blocked: 0, errored: 0, price: "fresh", wallet: "organizer", linksMissing: false, linksUnsaved: false, spendable: 10n, needed: 10n };

  it("lets a complete payment through, also when the balance can't be read", () => {
    expect(payBlocker(ok)).toBeNull();
    expect(payBlocker({ ...ok, spendable: null })).toBeNull();
    expect(payBlocker({ ...ok, wallet: "demo", spendable: null })).toBeNull();
  });

  it("gives every other state its own reason", () => {
    const states: Partial<PayState>[] = [
      { checking: true }, { ready: 0, errored: 1 }, { ready: 0, blocked: 1 }, { ready: 0 }, { price: "loading" }, { price: "unavailable" }, { price: "refused" },
      { wallet: "none" }, { wallet: "other" }, { spendable: 9n }, { linksMissing: true }, { linksUnsaved: true },
    ];
    const reasons = states.map((s) => payBlocker({ ...ok, ...s }));
    expect(reasons.every(Boolean)).toBe(true);
    expect(new Set(reasons).size).toBe(states.length);
  });
});

describe("walletFunds", () => {
  const answer = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("leaves out the reserve and XLM promised to offers", async () => {
    const body = { subentry_count: 2, num_sponsoring: 1, num_sponsored: 0, balances: [{ asset_type: "native", balance: "100.0000001", selling_liabilities: "10.0000000" }] };
    expect(await walletFunds("G", answer(200, body))).toEqual({ state: "ready", spendable: 875_000_001n });
    expect(await walletFunds("G", answer(200, { ...body, balances: [{ asset_type: "native", balance: "1.0000000" }] }))).toEqual({ state: "ready", spendable: 0n });
  });

  it("tells a missing account from a network problem", async () => {
    expect(await walletFunds("G", answer(404))).toEqual({ state: "missing" });
    await expect(walletFunds("G", answer(503))).rejects.toThrow();
  });
});
