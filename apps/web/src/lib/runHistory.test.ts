import { describe, expect, it } from "vitest";
import type { Run } from "@purse/client";
import fixture from "./fixtures/run4-history.json";
import { fetchRunHistory } from "./runHistory";
import { isComplete, mergeChainTxs, type RunTxs } from "./runTxs";

const run = JSON.parse(JSON.stringify(fixture.run), (_key, value: unknown) =>
  typeof value === "string" && /^\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value,
) as Run;
const responses = fixture.responses as Record<string, unknown>;

type Edit = (path: string, body: { _embedded?: { records: Array<Record<string, unknown>> } }) => void;
/** Horizon as recorded, optionally with one thing changed. */
function horizon(edit?: Edit) {
  return (async (url: string) => {
    const path = url.replace(/^https:\/\/[^/]+/, "");
    const body = structuredClone(responses[path]) as Parameters<Edit>[1] | undefined;
    if (!body) return new Response("{}", { status: 404 });
    edit?.(path, body);
    return new Response(JSON.stringify(body));
  }) as unknown as typeof fetch;
}

const PAY_1 = "3b086666f9f1adc3ae32d3d61949a0ba00e9bd11bc221a937186628ac877fb9d";
const PAY_2 = "62bc7f0692056bd27f31065ef39a5052cf59db19936298483d812b4af51cb41d";
const CLAIM = "252ef970d71586e3638a5f90e0629a6f87580b7e4cc3edfa61f510915feae645";
const FIX = "7fc15408286fc309f81c8f140f3749addd8be622f7651605b3f8e9e31adcb476";

describe("finding a run's transactions without recent events", () => {
  it("rebuilds every link of run 4 from Horizon alone", async () => {
    const txs = await fetchRunHistory(run, horizon());
    expect(txs).toMatchObject({ pays: [PAY_1, PAY_2], claims: { "2": CLAIM }, fixes: { "1": FIX }, refusalTxs: [], reclaims: {} });
    expect(isComplete(run, txs)).toBe(true);
  });

  it("does not link a payment whose amount differs from the receipt", async () => {
    const txs = await fetchRunHistory(run, horizon((path, body) => {
      if (!path.startsWith("/accounts/")) return;
      const pay = body._embedded!.records.find((r) => r.transaction_hash === PAY_1)!;
      (pay.asset_balance_changes as Array<{ amount: string }>)[0].amount = "866.5989812";
    }));
    expect(txs.pays).toEqual([PAY_2]);
    expect(isComplete(run, txs)).toBe(false);
  });

  it("does not link a claim that paid someone else, or a failed transaction", async () => {
    const other = await fetchRunHistory(run, horizon((path, body) => {
      if (!path.includes("/operations") || !path.startsWith("/ledgers/")) return;
      for (const op of body._embedded!.records) for (const c of (op.asset_balance_changes ?? []) as Array<{ to: string }>) c.to = run.organizer;
    }));
    expect(other.claims).toEqual({});
    const failed = await fetchRunHistory(run, horizon((path, body) => {
      if (path.startsWith("/accounts/")) body._embedded!.records.forEach((r) => (r.transaction_successful = false));
    }));
    expect(failed.pays).toEqual([]);
  });

  it("reports an outage instead of an empty history", async () => {
    await expect(fetchRunHistory(run, (async () => new Response("", { status: 429 })) as typeof fetch)).rejects.toThrow("429");
  });

  it("lets the network override a saved link, and keeps a saved one where the network has none", () => {
    const saved: RunTxs = { create: "old", pay: "old", pays: ["old1", "old2"], refusalTxs: [], claims: { "2": "old" }, reclaims: { "3": "kept" }, fixes: {} };
    const merged = mergeChainTxs(saved, { create: "new", pays: ["new1", "new2"], refusalTxs: [], claims: { "2": "new" }, reclaims: {}, fixes: {} });
    expect(merged).toMatchObject({ create: "new", pay: "new1", pays: ["new1", "new2"], claims: { "2": "new" }, reclaims: { "3": "kept" } });
  });
});
