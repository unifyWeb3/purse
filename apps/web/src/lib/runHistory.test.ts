import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { contractForRun, type Run } from "@purse/client";
import fixture from "./fixtures/run4-history.json";
import { fetchRunHistory, firstDestinations, purseCall } from "./runHistory";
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

describe("where the prizes were to go at first", () => {
  const G = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";
  const answer = (name: string) => {
    const entry = (kind: string, value: xdr.ScVal) => xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("destination"), val: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), value]) })]);
    const address = nativeToScVal(G, { type: "address" });
    const args = [address, xdr.ScVal.scvSymbol(name), address, nativeToScVal("Spring prizes"), xdr.ScVal.scvVec([entry("Wallet", address), entry("Claim", xdr.ScVal.scvBytes(Buffer.alloc(32)))])];
    return (async () => new Response(JSON.stringify({ _embedded: { records: [{ parameters: args.map((a) => ({ value: a.toXdr("base64") })) }] } }))) as unknown as typeof fetch;
  };

  it("reads the addresses from the transaction that saved the run, and none for a claim link", async () => {
    expect(await firstDestinations("ab", answer("create_run"))).toEqual([G, null]);
  });

  it("reads nothing from any other transaction", async () => {
    expect(await firstDestinations("ab", answer("pay_run"))).toEqual([]);
  });
});

describe("who asked Purse for what", () => {
  const purse = "CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W";
  const account = "CCT3WE3JGGHGUO6EVUPPVYXSK6BFKG62POMN47K5456QYUQY6JAMX5H3";
  const address = (a: string) => nativeToScVal(a, { type: "address" });
  const claim = [nativeToScVal(1696n, { type: "u64" }), nativeToScVal(2, { type: "u32" }), address(account), xdr.ScVal.scvBytes(Buffer.alloc(64))];
  const op = (...args: xdr.ScVal[]) => ({ type: "invoke_host_function", created_at: "", paging_token: "", transaction_hash: "", transaction_successful: true, parameters: args.map((a) => ({ value: a.toXdr("base64") })) });

  it("reads a claim sent straight to the contract, and one a passkey account passed on", () => {
    const read = { name: "claim", runId: 1696n, entryIndex: 2 };
    expect(purseCall(op(address(purse), xdr.ScVal.scvSymbol("claim"), ...claim), purse)).toEqual(read);
    // Transaction e874cbf2…f713 has this shape.
    expect(purseCall(op(address(account), xdr.ScVal.scvSymbol("execute"), address(purse), xdr.ScVal.scvSymbol("claim"), xdr.ScVal.scvVec(claim)), purse)).toEqual(read);
  });
  it("leaves calls to other contracts alone", () => {
    expect(purseCall(op(address(account), xdr.ScVal.scvSymbol("execute"), address(account), xdr.ScVal.scvSymbol("claim"), xdr.ScVal.scvVec(claim)), purse)).toBeNull();
    expect(purseCall(op(address(account), xdr.ScVal.scvSymbol("claim"), ...claim), purse)).toBeNull();
  });
});

describe("a run organized by a contract", () => {
  // Horizon answers 400 for /accounts/C…/operations, so the ledgers at the recorded times are read instead.
  const organizer = "CCT3WE3JGGHGUO6EVUPPVYXSK6BFKG62POMN47K5456QYUQY6JAMX5H3";
  const contract = contractForRun(4n).contractId;
  const T0 = 1_800_000_000;
  const at = (ledger: number) => T0 - (1000 - ledger) * 5;
  const address = (a: string) => nativeToScVal(a, { type: "address" });
  const op = (hash: string, time: number, over: Record<string, unknown> = {}) => ({ type: "invoke_host_function", created_at: new Date(time * 1000).toISOString(), paging_token: hash, transaction_hash: hash, transaction_successful: true, ...over });
  const moved = (amount: string) => [{ asset_type: "native", from: organizer, to: contract, amount }];
  const payRun = [address(contract), xdr.ScVal.scvSymbol("pay_run"), nativeToScVal(4n, { type: "u64" })].map((a) => ({ value: a.toXDR("base64") }));
  // The top-level call is another contract's `open`, which calls create_run and pay_run inside.
  const open = [address("CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W"), xdr.ScVal.scvSymbol("open")].map((a) => ({ value: a.toXDR("base64") }));
  const ledgers: Record<number, unknown[]> = {
    990: [op("decoy", at(990), { parameters: open, asset_balance_changes: moved("0.0000501") }), op("open-tx", at(990), { parameters: open, asset_balance_changes: moved("0.0000500") })],
    995: [op("pay-2", at(995), { parameters: open, asset_balance_changes: moved("0.0000700") }), op("failed", at(995), { transaction_successful: false, asset_balance_changes: moved("0.0000700") })],
    997: [op("refused", at(997), { parameters: payRun })],
  };
  const world = (async (url: string) => {
    const path = url.replace(/^https:\/\/[^/]+/, "");
    if (path.startsWith("/ledgers?")) return Response.json({ _embedded: { records: [{ sequence: 1000, closed_at: new Date(T0 * 1000).toISOString() }] } });
    const ledger = /^\/ledgers\/(\d+)(\/operations)?/.exec(path);
    if (!ledger) return new Response("{}", { status: 400 });
    const n = Number(ledger[1]);
    return Response.json(ledger[2] ? { _embedded: { records: ledgers[n] ?? [] } } : { closed_at: new Date(at(n) * 1000).toISOString() });
  }) as unknown as typeof fetch;
  const contractRun = {
    id: 4n,
    organizer,
    createdAt: at(990),
    entries: [],
    receipts: [{ rate: { observedAt: at(990) }, paidStroops: 500n }, { rate: { observedAt: at(995) }, paidStroops: 700n }],
    refusals: [{ observedAt: at(997) }],
  } as unknown as Run;

  it("finds the create, the payments by their exact amounts and the refusal by the call that touched the run", async () => {
    expect(await fetchRunHistory(contractRun, world)).toMatchObject({ create: "open-tx", pays: ["open-tx", "pay-2"], refusalTxs: ["refused"] });
  });
});
