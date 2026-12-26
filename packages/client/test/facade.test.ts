import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { SentTransaction } from "@stellar/stellar-sdk/contract";
import { PurseClient, TransactionFailedError, encodeDestination, normalizeRun, retryRead, wasNotApplied } from "../src/index";

const rate = {
  reflector: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  redstone: "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",
  reflector_price: 11_218_100_317_982n,
  redstone_price: 11_247_650_000_000n,
  reflector_ts: 1_797_844_200n,
  redstone_ts: 1_797_841_680n,
  median_price: 11_232_875_158_991n,
  divergence_bps: 26,
  reflector_max_age: 900n,
  redstone_max_age: 21600n,
  max_divergence_bps: 200,
  observed_at: 1_797_844_326n,
};

function receipt(entryIndexes: number[], paidStroops: bigint) {
  return {
    rate,
    payouts: entryIndexes.map((i) => ({ entry_index: i, usd_cents: 4000n, stroops: paidStroops / BigInt(entryIndexes.length), status: { tag: "Paid", values: undefined } })),
    paid_usd_cents: BigInt(entryIndexes.length) * 4000n,
    paid_stroops: paidStroops,
  };
}

const wallet = Keypair.random().publicKey();

function rawRun(receipts: unknown[]) {
  return {
    id: 7n,
    organizer: wallet,
    name: "Two-round run",
    created_at: 1_797_840_000n,
    total_usd_cents: 12_000n,
    status: { tag: receipts.length ? "Paid" : "Created", values: undefined },
    entries: [
      {
        label: "A",
        usd_cents: 4000n,
        destination: { tag: "Wallet", values: [wallet] },
        deadline: 0n,
        status: { tag: "Paid", values: undefined },
        stroops: 1n,
        claimed_at: 0n,
        claim_to: undefined,
      },
    ],
    receipt: receipts,
    refusals: [],
  };
}

test("normalizeRun exposes every payment round and the last one as receipt", () => {
  const run = normalizeRun(rawRun([receipt([0, 1, 2], 300n), receipt([3], 100n)]));
  assert.equal(run.status, "paid");
  assert.equal(run.receipts.length, 2);
  assert.equal(run.receipts[0].paidStroops, 300n);
  assert.equal(run.receipts[1].paidStroops, 100n);
  assert.equal(run.receipts[0].payouts.length, 3);
  assert.equal(run.receipt, run.receipts[1]);
  assert.equal(run.receipt?.payouts[0].entryIndex, 3);
});

test("normalizeRun with no payment rounds has empty receipts and null receipt", () => {
  const run = normalizeRun(rawRun([]));
  assert.equal(run.status, "created");
  assert.deepEqual(run.receipts, []);
  assert.equal(run.receipt, null);
});

test("encodeDestination produces the generated enum shapes", () => {
  assert.deepEqual(encodeDestination({ kind: "wallet", address: wallet }), { tag: "Wallet", values: [wallet] });
  assert.deepEqual(encodeDestination({ kind: "muxed", address: wallet, id: 9n }), { tag: "Muxed", values: [wallet, 9n] });
  const pk = "ab".repeat(32);
  const enc = encodeDestination({ kind: "claim", pubkeyHex: pk }) as { tag: string; values: Buffer[] };
  assert.equal(enc.tag, "Claim");
  assert.equal(Buffer.from(enc.values[0]).toString("hex"), pk);
});

function clientWithFakeGen(calls: unknown[]) {
  const client = new PurseClient({ signTransaction: async (xdr) => ({ signedTxXdr: xdr }) });
  const fakeGen = {
    set_destination: async (args: unknown) => {
      calls.push(args);
      return { signAndSend: async () => ({ result: undefined, sendTransactionResponse: { hash: "ab".repeat(32) } }) };
    },
  };
  (client as unknown as { genForSigner: () => unknown }).genForSigner = () => fakeGen;
  return client;
}

test("setDestination encodes run id, entry index, destination and deadline", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const client = clientWithFakeGen(calls);
  const out = await client.setDestination({
    organizer: wallet,
    runId: 5n,
    entryIndex: 3,
    destination: { kind: "wallet", address: wallet },
  });
  assert.deepEqual(out, { txHash: "ab".repeat(32) });
  assert.deepEqual(calls[0], {
    run_id: 5n,
    entry_index: 3,
    destination: { tag: "Wallet", values: [wallet] },
    deadline: 0n,
  });

  await client.setDestination({
    organizer: wallet,
    runId: 5n,
    entryIndex: 1,
    destination: { kind: "claim", pubkeyHex: "cd".repeat(32) },
    deadline: 1_900_000_000,
  });
  assert.equal(calls[1].deadline, 1_900_000_000n);
  assert.equal((calls[1].destination as { tag: string }).tag, "Claim");
});

test("setDestination rejects invalid deadline/destination combinations before sending", async () => {
  const calls: unknown[] = [];
  const client = clientWithFakeGen(calls);
  await assert.rejects(
    client.setDestination({ organizer: wallet, runId: 1n, entryIndex: 0, destination: { kind: "claim", pubkeyHex: "cd".repeat(32) } }),
    /positive deadline/,
  );
  await assert.rejects(
    client.setDestination({ organizer: wallet, runId: 1n, entryIndex: 0, destination: { kind: "wallet", address: wallet }, deadline: 5 }),
    /deadline 0/,
  );
  assert.equal(calls.length, 0);
});

test("retryRead rides out a few failures, then gives up with the last error", async () => {
  let calls = 0;
  assert.equal(await retryRead(async () => { if (++calls < 4) throw new Error("blip"); return "ok"; }, [0, 0, 0]), "ok");
  assert.equal(calls, 4);
  calls = 0;
  await assert.rejects(retryRead(async () => { calls++; throw new Error("down"); }, [0, 0, 0]), /down/);
  assert.equal(calls, 4);
});

test("only transactions that certainly had no effect may be sent again", () => {
  const { SendFailed, TransactionStillPending } = SentTransaction.Errors;
  assert.equal(wasNotApplied(new TransactionFailedError("ab")), true);
  assert.equal(wasNotApplied(new SendFailed('Sending failed {"status":"TRY_AGAIN_LATER"}')), true);
  assert.equal(wasNotApplied(new SendFailed('Sending failed {"status":"DUPLICATE"}')), false);
  assert.equal(wasNotApplied(new TransactionStillPending("timed out")), false);
  assert.equal(wasNotApplied(new Error("fetch failed")), false);
});
