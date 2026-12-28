import { describe, expect, it } from "vitest";
import type { Run } from "@purse/client";
import recorded from "./fixtures/incoming-payments.json";
import { incomingFrom, incomingPrizes, prizeOf } from "./incoming";
import type { Operation } from "./runHistory";

// Two demo payments, as Horizon returned them for the demo's first winner on 28 December 2026.
const operations = recorded as unknown as Operation[];
const ADA = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";
const TOMI = "GC4RGY6VW3IZ7MXVXWEZU5VD23LKNRFSNCYHL4KARBKKVCZ2FOC3Y7XJ";
const DEMO_ORGANIZER = "GAXUTJXDPOIGIC3UKUQ2VZHH43VMBAOTJ6YKTFITWEI3AR3VYQVGUVKG";

describe("prizes an address received", () => {
  it("are the transfers a Purse contract made to it, and nothing else", () => {
    const found = incomingFrom(operations, ADA);
    expect(found).toHaveLength(2);
    for (const p of found) expect(p).toMatchObject({ how: "paid", txHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(found[0].runId).toBeGreaterThan(1000n);
    expect(found[0].stroops).toBeGreaterThan(4_000_000_000n);
    // The organizer paid in those transactions. That isn't income.
    expect(incomingFrom(operations, DEMO_ORGANIZER)).toEqual([]);
  });

  it("keep the ID of an M address, so the prize can be told apart", () => {
    expect(incomingFrom(operations, TOMI)[0]).toMatchObject({ muxedId: "1" });
  });

  it("don't count a call that failed, or a token that isn't XLM", () => {
    expect(incomingFrom(operations.map((o) => ({ ...o, transaction_successful: false })), ADA)).toEqual([]);
    expect(incomingFrom(operations.map((o) => ({ ...o, asset_balance_changes: o.asset_balance_changes?.map((c) => ({ ...c, asset_type: "credit_alphanum4" })) })), ADA)).toEqual([]);
  });

  it("are none for an account that doesn't exist, and an error when the network doesn't answer", async () => {
    expect(await incomingPrizes(ADA, (async () => new Response("", { status: 404 })) as typeof fetch)).toEqual([]);
    await expect(incomingPrizes(ADA, (async () => new Response("", { status: 503 })) as typeof fetch)).rejects.toThrow("503");
  });

  it("are matched with the run's own record by address, ID and amount", () => {
    const [p] = incomingFrom(operations, TOMI);
    const entry = (over: object) => ({ label: "x", stroops: p.stroops, destination: { kind: "muxed", address: TOMI, id: 1n }, ...over });
    const run = { entries: [entry({ destination: { kind: "wallet", address: TOMI } }), entry({ stroops: 1n }), entry({ label: "Tomi A." })] } as unknown as Run;
    expect(prizeOf(run, p, TOMI)?.label).toBe("Tomi A.");
    expect(prizeOf({ entries: [] } as unknown as Run, p, TOMI)).toBeNull();
    expect(prizeOf(run, { ...p, entryIndex: 1, how: "claimed" }, TOMI)).toBe(run.entries[1]);
  });
});
