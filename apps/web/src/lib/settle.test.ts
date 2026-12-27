import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Account, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { addPending, pendingPayment, pendingSave, removePending } from "./pending";
import { settle, type TxLookup } from "./settle";
import { signedTx } from "./wallet";

const T = 1_798_000_000; // the network's time
const answer = (status: TxLookup["status"], latest = T, over: Partial<TxLookup> = {}): TxLookup => ({ status, latestLedgerCloseTime: String(latest), oldestLedgerCloseTime: String(T - 600_000), ...over });
const asks = (...answers: (TxLookup | Error)[]) => {
  const look = vi.fn();
  for (const a of answers) if (a instanceof Error) look.mockRejectedValueOnce(a); else look.mockResolvedValueOnce(a);
  return look;
};
const tx = { hash: "ab".repeat(32), validUntil: T + 300 };

describe("settle", () => {
  it("waits through silence and slowness for the result", async () => {
    const look = asks(answer("NOT_FOUND"), new Error("rpc down"), answer("SUCCESS", T + 20, { returnValue: nativeToScVal(1049n, { type: "u64" }) }));
    expect(await settle(tx, { look, everyMs: 1 })).toEqual({ status: "success", value: 1049n });
  });

  it("knows a transaction that ran and failed", async () => {
    expect(await settle(tx, { look: asks(answer("FAILED")), everyMs: 1 })).toEqual({ status: "failed" });
  });

  it("says never only when one node has seen every ledger that could have held it", async () => {
    const look = asks(answer("NOT_FOUND", T + 299), answer("NOT_FOUND", T + 300), new Error("rpc down"), answer("NOT_FOUND", T + 301), answer("NOT_FOUND", T + 306));
    expect(await settle(tx, { look, everyMs: 1 })).toEqual({ status: "never" });
    expect(look).toHaveBeenCalledTimes(5);
  });

  it("treats a request that hangs as no answer", async () => {
    const look = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(answer("FAILED"));
    expect(await settle(tx, { look, everyMs: 1, timeoutMs: 5 })).toEqual({ status: "failed" });
  });

  it("asks once more before never, since one answer can straddle a new ledger", async () => {
    const look = asks(answer("NOT_FOUND", T + 301), answer("SUCCESS", T + 306));
    expect(await settle(tx, { look, everyMs: 1 })).toEqual({ status: "success", value: null });
  });

  it("stops early when something else did the same, unless it was this one after all", async () => {
    const overtaken = async () => true;
    expect(await settle(tx, { look: asks(answer("NOT_FOUND"), answer("NOT_FOUND")), overtaken, everyMs: 1 })).toEqual({ status: "overtaken" });
    expect(await settle(tx, { look: asks(answer("NOT_FOUND"), answer("SUCCESS")), overtaken, everyMs: 1 })).toEqual({ status: "success", value: null });
  });

  it("does not call a transaction from before the node's memory never", async () => {
    const look = asks(answer("NOT_FOUND", T + 900_000, { oldestLedgerCloseTime: T + 300_000 }));
    expect(await settle(tx, { look, everyMs: 1 })).toEqual({ status: "forgotten" });
  });

  it("keeps asking about a transaction without a time limit, until the page is left", async () => {
    const look = vi.fn(async () => answer("NOT_FOUND", T + 999_999));
    let asked = 0;
    expect(await settle({ ...tx, validUntil: null }, { look, everyMs: 1, stop: () => ++asked > 3 })).toEqual({ status: "stopped" });
  });
});

describe("signedTx", () => {
  // Regression: the SDK takes the limit from the visitor's clock. Ten minutes fast makes a
  // transaction valid for fifteen, and the page used to say "safe to do again" after six.
  it("reads the real hash and limit, whatever the visitor's clock says", () => {
    vi.useFakeTimers({ now: (T + 600) * 1000 });
    const key = Keypair.random();
    const built = new TransactionBuilder(new Account(key.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(Operation.bumpSequence({ bumpTo: "2" })).setTimeout(300).build();
    vi.useRealTimers();
    built.sign(key);
    const signed = signedTx(built.toXDR(), Networks.TESTNET);
    expect(signed).toEqual({ hash: Buffer.from(built.hash()).toString("hex"), validUntil: T + 900 });
    expect(signed.hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("pending transactions", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("are found again after a reload, by run", () => {
    addPending({ ...tx, kind: "pay", runId: "7", entries: [0, 2] });
    addPending({ hash: "cd".repeat(32), validUntil: null, kind: "save" });
    expect(pendingPayment(7n)).toEqual({ ...tx, kind: "pay", runId: "7", entries: [0, 2] });
    expect(pendingPayment(8n)).toBeNull();
    expect(pendingSave()?.hash).toBe("cd".repeat(32));
    removePending(tx.hash);
    expect(pendingPayment(7n)).toBeNull();
  });

  it("survive broken storage", () => {
    localStorage.setItem("purse.pending-tx.v1", '[{"kind":"pay","hash":"x"},null,5]');
    expect(pendingPayment(7n)).toBeNull();
    localStorage.setItem("purse.pending-tx.v1", "{");
    expect(pendingSave()).toBeNull();
  });
});
