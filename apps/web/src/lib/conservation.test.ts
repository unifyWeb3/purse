import { describe, expect, it } from "vitest";
import type { Entry, EntryStatus, Receipt } from "@purse/client";
import { computeConservation, conservationText, usdByOutcome } from "./conservation";
import { entriesByRound, paymentState, roundByEntry, roundTx, totalsAcrossRounds } from "./rounds";

function entry(index: number, status: EntryStatus, stroops: bigint, kind: "wallet" | "claim" = "wallet"): Entry {
  return {
    index,
    label: `w${index}`,
    usdCents: 1000n,
    destination: kind === "wallet" ? { kind: "wallet", address: "G" } : { kind: "claim", pubkeyHex: "00".repeat(32) },
    deadline: 0,
    status,
    stroops,
    claimedAt: 0,
    claimTo: null,
  };
}

function receipt(payouts: Array<[number, bigint]>): Receipt {
  const stroops = payouts.reduce((a, [, s]) => a + s, 0n);
  return {
    rate: {} as Receipt["rate"],
    payouts: payouts.map(([entryIndex, s]) => ({ entryIndex, usdCents: 1000n, stroops: s, status: "paid" as const })),
    paidUsdCents: BigInt(payouts.length) * 1000n,
    paidStroops: stroops,
  };
}

describe("computeConservation", () => {
  it("is empty when nothing was funded", () => {
    const c = computeConservation({ receipts: [], entries: [entry(0, "pending", 0n)] });
    expect(c.state).toBe("empty");
    expect(conservationText(c)).toBe("Nothing funded yet.");
  });

  it("balances a single round with paid and held entries", () => {
    const c = computeConservation({
      receipts: [receipt([[0, 100n], [1, 50n]])],
      entries: [entry(0, "paid", 100n), entry(1, "held", 50n, "claim"), entry(2, "pending", 0n)],
    });
    expect(c).toMatchObject({ state: "balanced", fundedStroops: 150n, paidStroops: 100n, heldStroops: 50n, returnedStroops: 0n, differenceStroops: 0n });
  });

  it("sums funding over several rounds and ignores the entries still pending", () => {
    const c = computeConservation({
      receipts: [receipt([[0, 100n], [2, 70n]]), receipt([[1, 90n]])],
      entries: [entry(0, "paid", 100n), entry(1, "paid", 90n), entry(2, "paid", 70n), entry(3, "pending", 0n)],
    });
    expect(c.state).toBe("balanced");
    expect(c.fundedStroops).toBe(260n);
    expect(c.paidStroops).toBe(260n);
  });

  it("counts claimed as paid and reclaimed as returned", () => {
    const c = computeConservation({
      receipts: [receipt([[0, 100n], [1, 40n], [2, 60n]]), receipt([[3, 25n]])],
      entries: [
        entry(0, "paid", 100n),
        entry(1, "claimed", 40n, "claim"),
        entry(2, "reclaimed", 60n, "claim"),
        entry(3, "held", 25n, "claim"),
      ],
    });
    expect(c).toMatchObject({ state: "balanced", fundedStroops: 225n, paidStroops: 140n, heldStroops: 25n, returnedStroops: 60n });
    expect(conservationText(c)).toBe("Sent 0.0000225 XLM = paid 0.0000140 + held for claims 0.0000025 + returned 0.0000060");
  });

  it("reports a mismatch when funding and payouts disagree (never forces a check mark)", () => {
    const short = computeConservation({ receipts: [receipt([[0, 100n]])], entries: [entry(0, "paid", 99n)] });
    expect(short.state).toBe("mismatch");
    expect(short.differenceStroops).toBe(1n);
    const over = computeConservation({ receipts: [receipt([[0, 100n]])], entries: [entry(0, "paid", 100n), entry(1, "held", 5n, "claim")] });
    expect(over.state).toBe("mismatch");
    expect(over.differenceStroops).toBe(-5n);
    // XLM recorded on entries with no receipt at all is also not "nothing funded".
    expect(computeConservation({ receipts: [], entries: [entry(0, "paid", 10n)] }).state).toBe("mismatch");
  });

  it("is exact for large stroop amounts (no float rounding)", () => {
    const big = 9_007_199_254_740_993n; // > Number.MAX_SAFE_INTEGER
    const c = computeConservation({ receipts: [receipt([[0, big]])], entries: [entry(0, "paid", big)] });
    expect(c.state).toBe("balanced");
    expect(c.fundedStroops).toBe(big);
  });
});

describe("rounds", () => {
  const r1 = receipt([[0, 1n], [2, 1n]]);
  const r2 = receipt([[1, 1n]]);
  const entries = [entry(0, "paid", 1n), entry(1, "paid", 1n), entry(2, "paid", 1n), entry(3, "pending", 0n)];

  it("maps each paid entry to its round", () => {
    expect([...roundByEntry([r1, r2])]).toEqual([[0, 1], [2, 1], [1, 2]]);
  });

  it("orders entries by round and puts unpaid ones last", () => {
    const order = entriesByRound({ entries, receipts: [r1, r2] }).map((x) => [x.entry.index, x.round]);
    expect(order).toEqual([[0, 1], [2, 1], [1, 2], [3, null]]);
  });

  it("derives payment state from entry statuses, not the run status", () => {
    expect(paymentState({ entries, receipts: [] })).toBe("none");
    expect(paymentState({ entries, receipts: [r1, r2] })).toBe("part");
    expect(paymentState({ entries: entries.slice(0, 3), receipts: [r1, r2] })).toBe("full");
  });

  it("sums totals across rounds", () => {
    expect(totalsAcrossRounds([r1, r2])).toEqual({ usdCents: 3000n, stroops: 3n });
  });

  it("only attributes a tx to a round when the hashes line up", () => {
    expect(roundTx({ pay: "p", pays: ["a", "b"] }, 2, 2)).toBe("b");
    expect(roundTx({ pay: "p", pays: [] }, 1, 1)).toBe("p");
    expect(roundTx({ pay: "p", pays: ["b"] }, 1, 2)).toBeUndefined();
    expect(roundTx({ pay: "p", pays: [] }, 2, 2)).toBeUndefined();
  });
});

describe("conservationText", () => {
  it("leaves out the parts that are zero", () => {
    const c = computeConservation({ receipts: [receipt([[0, 50n]])], entries: [entry(0, "held", 50n, "claim")] });
    expect(conservationText(c)).toBe("Sent 0.0000050 XLM = held for claims 0.0000050");
  });

  it("still shows both sides when they differ", () => {
    const c = computeConservation({ receipts: [receipt([[0, 50n]])], entries: [entry(0, "pending", 0n)] });
    expect(c.state).toBe("mismatch");
    expect(conservationText(c)).toBe("Sent 0.0000050 XLM = nothing recorded");
  });
});

describe("usdByOutcome", () => {
  it("counts a claimed prize as paid, not held", () => {
    const e = (status: string, usdCents: bigint) => ({ status, usdCents }) as unknown as Entry;
    expect(usdByOutcome([e("paid", 7000n), e("claimed", 3000n), e("held", 500n), e("reclaimed", 20n), e("pending", 2000n)]))
      .toEqual({ paid: 10000n, held: 500n, returned: 20n });
  });
});
