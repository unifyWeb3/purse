import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { encodeMuxedAddress } from "@purse/client/encoding";
import { purseContracts } from "@purse/client";
import { compare, findPayment, purseRecord, rateHash, readPaymentInput, readRateHash, worthCents, xlmReceived } from "./paymentRate";

const HASH = "d4c5adff51ea0b87a4b50e9bef710145ac89e16d15ac3f588eb163bbd78ee089";
const base = { created_at: "2026-12-28T22:21:46Z", paging_token: "1", transaction_hash: HASH, transaction_successful: true };
const pay = (to: string, amount: string, over = {}) => ({ ...base, type: "payment", asset_type: "native", from: "SRC", to, amount, ...over });

describe("reading what somebody pasted", () => {
  it.each([HASH, HASH.toUpperCase(), `https://stellar.expert/explorer/public/tx/${HASH}`, `  https://stellarchain.io/transactions/${HASH}?tab=ops `, `Your payment ${HASH}.`])("finds the hash in %s", (raw) => {
    expect(readPaymentInput(raw)).toEqual({ kind: "hash", hash: HASH });
  });
  it.each(["", "hello", HASH.slice(1), `${HASH}ab`, "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO"])("doesn't take %j for one", (raw) => {
    expect(readPaymentInput(raw)).toEqual({ kind: "invalid" });
  });
  it("recognizes a secret key, also inside a claim link", () => {
    const secret = `S${"A".repeat(55)}`;
    expect(readPaymentInput(secret).kind).toBe("secret");
    expect(readPaymentInput(`https://purse-lime.vercel.app/c/1/2#${secret}`).kind).toBe("secret");
  });
});

describe("who received XLM", () => {
  it("adds up ordinary payments, new accounts and conversions, and leaves other assets out", () => {
    expect(
      xlmReceived([
        pay("A", "1.0000001"),
        pay("A", "2.0000000"),
        pay("B", "5.0000000", { asset_type: "credit_alphanum4" }),
        { ...base, type: "create_account", funder: "SRC", account: "C", starting_balance: "3.0000000" },
        pay("D", "4.0000000", { type: "path_payment_strict_send" }),
      ]),
    ).toEqual([
      { to: "A", stroops: 30_000_001n },
      { to: "C", stroops: 30_000_000n },
      { to: "D", stroops: 40_000_000n },
    ]);
  });

  it("doesn't count a claimable balance as received: nobody has it yet", () => {
    expect(xlmReceived([{ ...base, type: "create_claimable_balance", asset: "native", amount: "6.0000000" } as never])).toEqual([]);
  });

  it("keeps two muxed IDs on one account apart, and ignores an account paying itself", () => {
    const G = Keypair.random().publicKey();
    const purse = purseContracts[0].contractId;
    const m1 = encodeMuxedAddress(G, 1n);
    const m2 = encodeMuxedAddress(G, 2n);
    expect(xlmReceived([pay(G, "1.0000000", { to_muxed_id: "1" }), pay(G, "2.0000000", { to_muxed_id: "2" }), pay(G, "3.0000000", { from: G })])).toEqual([
      { to: m1, stroops: 10_000_000n },
      { to: m2, stroops: 20_000_000n },
    ]);
    const moved = { asset_type: "native", from: purse, to: G, amount: "4.0000000" };
    expect(xlmReceived([{ ...base, type: "invoke_host_function", asset_balance_changes: [{ ...moved, destination_muxed_id: "7" }, moved] }]).map((r) => r.to)).toEqual([encodeMuxedAddress(G, 7n), G]);
  });

  it("counts a contract's payout once, not also on its way in", () => {
    const purse = purseContracts[0].contractId;
    const moved = (from: string, to: string, amount: string) => ({ asset_type: "native", from, to, amount });
    expect(xlmReceived([{ ...base, type: "invoke_host_function", asset_balance_changes: [moved("O", purse, "9.0000000"), moved(purse, "W", "9.0000000")] }])).toEqual([{ to: "W", stroops: 90_000_000n }]);
  });
});

describe("finding a payment", () => {
  const world = (on: { public?: number; testnet?: number }) =>
    (async (url: string) => {
      const status = url.includes("testnet") ? (on.testnet ?? 404) : (on.public ?? 404);
      if (status !== 200) return new Response("", { status });
      return Response.json(url.includes("/operations") ? { _embedded: { records: [pay("A", "2.0000000")] } } : { created_at: base.created_at, successful: true });
    }) as unknown as typeof fetch;

  it("asks both networks and says which one had it", async () => {
    expect(await findPayment(HASH, world({ public: 200 }), [])).toMatchObject({ network: "public", at: 1_798_496_506, received: [{ to: "A", stroops: 20_000_000n }], purse: null });
    expect((await findPayment(HASH, world({ testnet: 200, public: 500 }), []))?.network).toBe("testnet");
  });
  it("says it can't read a claimed claimable balance, rather than that nobody received XLM", async () => {
    const fetchImpl = (async (url: string) => (url.endsWith("/operations?limit=200") ? Response.json({ _embedded: { records: [{ ...base, type: "claim_claimable_balance", balance_id: "00" }] } }) : Response.json({ created_at: base.created_at, successful: true }))) as unknown as typeof fetch;
    expect(await findPayment(HASH, fetchImpl, [])).toMatchObject({ received: [], unreadable: true });
  });
  it("says it doesn't exist only when both networks said so", async () => {
    expect(await findPayment(HASH, world({}), [])).toBeNull();
    await expect(findPayment(HASH, world({ public: 500 }), [])).rejects.toThrow("500");
  });
});

describe("the sums", () => {
  it("finds the rate behind a payment and what the promise was worth", () => {
    // $30.00 paid as 259.4978907 XLM while XLM traded at $0.11.
    const c = compare(3000n, 2_594_978_907n, 11_000_000_000_000n);
    expect(c).toEqual({ used: 11_560_787_611_442n, fair: 2_727_272_727n, bps: -485n });
    expect(worthCents(2_594_978_907n, 11_000_000_000_000n)).toBe(2854n);
  });
  it("is even when the payment used the market's own price", () => {
    expect(compare(3000n, 2_727_272_727n, 11_000_000_000_000n).bps).toBe(0n);
  });
});

it("carries a whole check in the part of a link that no server sees", () => {
  const q = { hash: HASH, usd: "1,250.00", to: "GA" };
  expect(readRateHash(rateHash(q))).toEqual({ tx: HASH, usd: "1,250.00", to: "GA" });
  expect(readRateHash("")).toBeNull();
});

describe("a payment Purse made", () => {
  const purse = purseContracts[0].contractId;
  const rate = (observedAt: number, medianPrice: bigint) => ({ observedAt, medianPrice });
  const G = Keypair.random().publicKey();
  const run = {
    entries: [
      { index: 0, destination: { kind: "wallet", address: "A" }, status: "paid" },
      { index: 1, destination: { kind: "claim", pubkeyHex: "ab" }, status: "claimed", claimTo: "C" },
      { index: 2, destination: { kind: "muxed", address: G, id: 1n }, status: "paid" },
      { index: 3, destination: { kind: "muxed", address: G, id: 2n }, status: "paid" },
    ],
    receipts: [
      { rate: rate(100, 11n), payouts: [{ entryIndex: 0, usdCents: 5000n, stroops: 50n }, { entryIndex: 1, usdCents: 3000n, stroops: 30n }], paidUsdCents: 8000n, paidStroops: 80n },
      { rate: rate(200, 12n), payouts: [{ entryIndex: 2, usdCents: 2000n, stroops: 20n }, { entryIndex: 3, usdCents: 700n, stroops: 7n }], paidUsdCents: 2700n, paidStroops: 27n },
    ],
  } as unknown as Parameters<typeof purseRecord>[0];
  const sent = (from: string, to: string, stroops: bigint) => ({ from, to, stroops });

  it("takes a claimed prize's dollars, rate and time from the payment before it", () => {
    expect(purseRecord(run, { at: 900, purse: { runId: 1n, claimed: 1 }, transfers: [sent(purse, "C", 30n)] })).toMatchObject({ at: 100, price: 11n, whole: { cents: 3000n, stroops: 30n } });
  });
  it("finds the round by its time, with the dollars of every account paid in it, muxed IDs apart", () => {
    const second = purseRecord(run, { at: 200, purse: { runId: 1n, claimed: null }, transfers: [sent(purse, encodeMuxedAddress(G, 1n), 20n), sent(purse, encodeMuxedAddress(G, 2n), 7n)] });
    expect(second).toMatchObject({ price: 12n, whole: { cents: 2700n, stroops: 27n } });
    expect([...second!.accounts]).toEqual([[encodeMuxedAddress(G, 1n), 2000n], [encodeMuxedAddress(G, 2n), 700n]]);
  });
  it("counts only accounts the contract itself paid", () => {
    const second = purseRecord(run, { at: 200, purse: { runId: 1n, claimed: null }, transfers: [sent("SOMEONE", encodeMuxedAddress(G, 1n), 20n)] });
    expect([...second!.accounts]).toEqual([]);
  });
  it("says nothing when the run has no such payment", () => {
    expect(purseRecord(run, { at: 150, purse: { runId: 1n, claimed: null }, transfers: [] })).toBeNull();
  });
  it("isn't fooled by a transaction that names a prize but moved some other amount", () => {
    expect(purseRecord(run, { at: 900, purse: { runId: 1n, claimed: 1 }, transfers: [sent(purse, "C", 31n)] })).toBeNull();
  });
  it("isn't fooled by a forged claim: the right amount from an ordinary account, to somebody else, or for a prize not claimed", () => {
    expect(purseRecord(run, { at: 900, purse: { runId: 1n, claimed: 1 }, transfers: [sent("FORGER", "C", 30n)] })).toBeNull();
    expect(purseRecord(run, { at: 900, purse: { runId: 1n, claimed: 1 }, transfers: [sent(purse, "OTHER", 30n)] })).toBeNull();
    const held = { ...run, entries: run.entries.map((e) => (e.index === 1 ? { ...e, status: "held" } : e)) } as typeof run;
    expect(purseRecord(held, { at: 900, purse: { runId: 1n, claimed: 1 }, transfers: [sent(purse, "C", 30n)] })).toBeNull();
  });
});
