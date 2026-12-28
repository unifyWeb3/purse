import { describe, expect, it, vi } from "vitest";
import { TransactionFailedError, type Entry, type Run } from "@purse/client";
import { claimPrize, demoRound, explain, followPayment, followSave, payRound, saveRun } from "./deliver";
import type { SignedTx } from "./pending";
import type { Settled } from "./settle";

const tx: SignedTx = { hash: "ab".repeat(32), validUntil: 1 };
const entry = (index: number, over: Partial<Entry> = {}) => ({ index, status: "pending", destination: { kind: "wallet", address: "G" }, ...over }) as Entry;
const run = (...entries: Entry[]) => ({ entries }) as Run;
const waiting = run(entry(0), entry(1));
const done = run(entry(0, { status: "paid" }), entry(1));

/** A payment page's surroundings. `chain` is what the run looks like at each successive read. */
function world(over: { chain?: (Run | null | Error)[]; end?: Settled; send?: (onSigned: (t: SignedTx) => void) => Promise<{ txHash: string; refused: boolean }>; pending?: SignedTx & { entries: number[] } } = {}) {
  const chain = [...(over.chain ?? [waiting])];
  const readRun = vi.fn(async () => {
    const now = chain.length > 1 ? chain.shift()! : chain[0];
    if (now instanceof Error) throw now;
    return now;
  });
  return {
    readRun,
    settle: vi.fn(async () => over.end ?? ({ status: "stopped" } as Settled)),
    forget: vi.fn(),
    remember: vi.fn(),
    onUnknown: vi.fn(),
    pending: () => over.pending ?? null,
    send: vi.fn(over.send ?? (async (onSigned: (t: SignedTx) => void) => (onSigned(tx), { txHash: tx.hash, refused: false }))),
    slowMs: 5,
  };
}
const winners = [entry(0), entry(1)];
const fails = (e: Error, signed: boolean) => async (onSigned: (t: SignedTx) => void) => {
  if (signed) onSigned(tx);
  throw e;
};

describe("payRound", () => {
  it("remembers a payment as soon as it is signed, and forgets it once it is confirmed", async () => {
    const w = world();
    expect(await payRound(winners, w)).toEqual({ kind: "paid", txHash: tx.hash });
    expect(w.remember).toHaveBeenCalledWith(tx);
    expect(w.remember.mock.invocationCallOrder[0]).toBeLessThan(w.forget.mock.invocationCallOrder[0]);
  });

  it("does not sign again while an earlier payment is unknown, also after a reload", async () => {
    const w = world({ pending: { ...tx, entries: [0] }, end: { status: "success", value: ["Paid", {}] } });
    expect(await payRound(winners, w)).toEqual({ kind: "paid", txHash: tx.hash });
    expect(w.send).not.toHaveBeenCalled();
    expect(w.forget).toHaveBeenCalledWith(tx.hash);
  });

  it("does not sign when another tab has paid one of them, or when the run can't be read", async () => {
    const paid = world({ chain: [done] });
    expect(await payRound(winners, paid)).toEqual({ kind: "already" });
    const offline = world({ chain: [new Error("offline")] });
    expect(await payRound(winners, offline)).toMatchObject({ kind: "problem", message: expect.stringMatching(/can't be reached/) });
    expect(paid.send).not.toHaveBeenCalled();
    expect(offline.send).not.toHaveBeenCalled();
  });

  it("does not pay a claim link that was replaced", async () => {
    const claim = (pubkeyHex: string) => entry(0, { destination: { kind: "claim", pubkeyHex } });
    const w = world({ chain: [run(claim("bb"))] });
    expect(await payRound([claim("aa")], w)).toEqual({ kind: "links-replaced" });
    expect(w.send).not.toHaveBeenCalled();
  });

  it("does not pay an address that another tab changed after this page loaded", async () => {
    const wallet = (address: string) => entry(0, { destination: { kind: "wallet", address } });
    const muxed = (id: bigint) => entry(0, { destination: { kind: "muxed", address: "GA", id } });
    const claim = entry(0, { destination: { kind: "claim", pubkeyHex: "aa" } });
    for (const [shown, now] of [[wallet("GA"), wallet("GB")], [muxed(1n), muxed(2n)], [wallet("GA"), muxed(1n)], [wallet("GA"), claim]]) {
      const w = world({ chain: [run(now)] });
      expect(await payRound([shown], w)).toEqual({ kind: "address-changed" });
      expect(w.send).not.toHaveBeenCalled();
    }
    expect(await payRound([muxed(1n)], world({ chain: [run(muxed(1n))] }))).toMatchObject({ kind: "paid" });
  });

  // Regression, the judge's blocker: another payment had succeeded, and this said "nothing was paid".
  it.each([
    ["before signing", new Error("HostError: entry not pending"), false],
    ["on-chain", new TransactionFailedError("ab"), true],
  ])("after failing %s, looks at the run before saying anything", async (_where, error, signed) => {
    expect(await payRound(winners, world({ chain: [waiting, done], send: fails(error, signed) }))).toEqual({ kind: "already" });
    expect(await payRound(winners, world({ chain: [waiting, waiting], send: fails(error, signed) }))).toMatchObject({ kind: "problem", message: expect.stringMatching(/Try again/) });
    const blind = await payRound(winners, world({ chain: [waiting, new Error("offline")], send: fails(error, signed) }));
    expect(blind).toMatchObject({ kind: "problem", message: expect.stringMatching(/can't be read right now, so reload/) });
  });

  it("follows a signed payment whose answer was lost", async () => {
    const w = world({ send: fails(new Error("fetch failed"), true), end: { status: "success", value: ["Paid", {}] } });
    expect(await payRound(winners, w)).toEqual({ kind: "paid", txHash: tx.hash });
    expect(w.onUnknown).toHaveBeenCalled();
    expect(w.settle).toHaveBeenCalledTimes(1);
  });

  it("follows a slow one without waiting for the SDK to give up", async () => {
    const w = world({ send: (onSigned) => (onSigned(tx), new Promise(() => {})), end: { status: "overtaken" } });
    expect(await payRound(winners, w)).toEqual({ kind: "already" });
    expect(w.onUnknown).toHaveBeenCalled();
  });

  it("offers XLM only when that is the problem", async () => {
    expect(await payRound(winners, world({ send: fails(new Error("Account not found: G"), false) }))).toMatchObject({ topUp: true });
    expect(await payRound(winners, world({ send: fails(new Error("User declined"), false) }))).toEqual({ kind: "problem", message: "Signing was cancelled, so this payment wasn't sent." });
  });
});

describe("followPayment", () => {
  const follow = (end: Settled, chain: (Run | null | Error)[] = [waiting]) => followPayment(tx, [0, 1], world({ end, chain }));

  it("tells a refusal from a payment by what the contract returned", async () => {
    expect(await follow({ status: "success", value: ["Refused", {}] })).toEqual({ kind: "refused", txHash: tx.hash });
    expect(await follow({ status: "success", value: ["Paid", {}] })).toEqual({ kind: "paid", txHash: tx.hash });
  });

  it("says 'pay again' only when the run shows them unpaid", async () => {
    for (const status of ["never", "failed"] as const) {
      expect(await follow({ status })).toMatchObject({ kind: "problem", message: expect.stringMatching(/again/) });
      expect(await follow({ status }, [done])).toEqual({ kind: "already" });
    }
  });

  it("keeps the record when the page is left", async () => {
    const w = world({ end: { status: "stopped" } });
    expect(await followPayment(tx, [0], w)).toEqual({ kind: "left" });
    expect(w.forget).not.toHaveBeenCalled();
  });

  it("watches the run for these winners", async () => {
    const w = world({ chain: [done] });
    await followPayment(tx, [1], w);
    const overtaken = (w.settle.mock.calls as unknown as [SignedTx, () => Promise<boolean>][])[0][1];
    expect(await overtaken()).toBe(false); // winner 1 is still waiting, only winner 0 is paid
    await followPayment(tx, [0], w);
    expect(await (w.settle.mock.calls as unknown as [SignedTx, () => Promise<boolean>][])[1][1]()).toBe(true);
  });
});

describe("demoRound", () => {
  const lost = () => Promise.reject(new Error("502"));

  it("looks at the run when the demo server's answer is lost", async () => {
    expect(await demoRound([0], lost, () => "No answer.", { readRun: async () => done })).toEqual({ kind: "already" });
    expect(await demoRound([0], lost, () => "No answer.", { readRun: async () => waiting })).toMatchObject({ kind: "problem", message: "No answer." });
    expect(await demoRound([0], async () => ({ txHash: "h", outcome: "refused" }), () => "", { readRun: async () => waiting })).toEqual({ kind: "refused", txHash: "h" });
  });
});

describe("explain", () => {
  it("covers a demo payment whose answer was lost", async () => {
    expect(await explain("No answer.", [0], { readRun: async () => done })).toEqual({ kind: "already" });
    expect(await explain("No answer.", [0], { readRun: async () => waiting })).toEqual({ kind: "problem", message: "No answer.", topUp: false });
  });
});

describe("saveRun", () => {
  const steps = (send: (onSigned: (t: SignedTx) => void) => Promise<{ runId: bigint; txHash: string }>, end: Settled = { status: "stopped" }) => ({ send, settle: async () => end, remember: vi.fn(), forget: vi.fn(), slowMs: 5 });

  it("remembers the run once signed and finds its number when the answer is lost", async () => {
    const s = steps(fails(new Error("fetch failed"), true), { status: "success", value: 1050n });
    expect(await saveRun(s)).toEqual({ kind: "saved", runId: 1050n, txHash: tx.hash });
    expect(s.remember).toHaveBeenCalledWith(tx);
    expect(s.forget).toHaveBeenCalledWith(tx.hash);
  });

  it("invites saving again only when the run can't exist", async () => {
    for (const status of ["never", "failed"] as const) expect(await followSave(tx, steps(async () => ({ runId: 1n, txHash: "" }), { status }))).toMatchObject({ message: expect.stringMatching(/can't go through any more. You can save it again/) });
    expect(await followSave(tx, steps(async () => ({ runId: 1n, txHash: "" }), { status: "forgotten" }))).toMatchObject({ message: expect.not.stringMatching(/You can save/) });
  });
});

describe("claimPrize", () => {
  const me = "GME";
  const held = { status: "held", claimTo: null } as const;
  const mine = { status: "claimed", claimTo: me } as const;
  const theirs = { status: "claimed", claimTo: "GOTHER" } as const;
  const claim = (over: Partial<Parameters<typeof claimPrize>[1]> = {}) => {
    const s = { readPrize: vi.fn(async () => held), settle: vi.fn(async (): Promise<Settled> => ({ status: "stopped" })), send: async (onSigned: (t: SignedTx) => void) => (onSigned(tx), { txHash: tx.hash }), onSigned: vi.fn(), onUnknown: vi.fn(), slowMs: 5, ...over };
    return claimPrize(me, s as Parameters<typeof claimPrize>[1]).then((end) => ({ end, s }));
  };

  it("reports the transaction that brought the prize", async () => {
    expect((await claim()).end).toEqual({ kind: "claimed", txHash: tx.hash });
  });

  it("says someone else was first instead of a plain failure", async () => {
    expect((await claim({ send: fails(new TransactionFailedError(tx.hash), true), readPrize: async () => theirs })).end).toEqual({ kind: "gone" });
  });

  it("recognises its own claim when the answer to it was lost", async () => {
    expect((await claim({ send: fails(new Error("fetch failed"), true), settle: async () => ({ status: "overtaken" }), readPrize: async () => mine })).end).toEqual({ kind: "claimed", txHash: null });
    const slow = await claim({ send: (onSigned) => (onSigned(tx), new Promise(() => {})), settle: async () => ({ status: "success", value: 1n }) });
    expect(slow.end).toEqual({ kind: "claimed", txHash: tx.hash });
    expect(slow.s.onUnknown).toHaveBeenCalled();
  });

  it("offers another try only when the first can no longer go through", async () => {
    expect((await claim({ send: fails(new Error("fetch failed"), true), settle: async () => ({ status: "never" }) })).end).toMatchObject({ kind: "problem", message: expect.stringMatching(/can't go through any more. You can try again/) });
    expect((await claim({ send: fails(new Error("fetch failed"), true) })).end).toEqual({ kind: "left" });
  });

  it("says that nothing was sent when the wallet was closed", async () => {
    const { end, s } = await claim({ send: fails(new Error("User declined"), false) });
    expect(end).toMatchObject({ kind: "problem", message: expect.stringMatching(/cancelled, so this claim wasn't sent/) });
    expect(s.readPrize).not.toHaveBeenCalled();
  });
});
