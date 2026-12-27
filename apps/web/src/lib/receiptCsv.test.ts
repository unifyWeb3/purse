import { describe, expect, it } from "vitest";
import type { Entry, Receipt, Run } from "@purse/client";
import { receiptCsv } from "./receiptCsv";
import type { RunTxs } from "./runTxs";

const G = "GBS4CNPGBMRJBA4UEFJRFQFBVMWO7YWB4KMQ5FQKJVBMNPQKW7QKISZO";
const C = "C" + "A".repeat(55);
const tx = (n: number) => String(n).repeat(64).slice(0, 64);

const entry = (index: number, over: Partial<Entry>): Entry => ({
  index, label: `w${index}`, usdCents: 5000n, destination: { kind: "wallet", address: G }, deadline: 0, status: "paid", stroops: 4324964845n, claimedAt: 0, claimTo: null, ...over,
});
const receipt = (entries: number[], medianPrice: bigint): Receipt =>
  ({ rate: { medianPrice, observedAt: 1_798_318_800 }, payouts: entries.map((entryIndex) => ({ entryIndex })), paidUsdCents: 0n, paidStroops: 0n }) as unknown as Receipt;
const run = (entries: Entry[], receipts: Receipt[]) => ({ id: 1001n, name: "x", entries, receipts, refusals: [] }) as unknown as Run;
const txs: RunTxs = { pays: [tx(1), tx(2)], refusalTxs: [], claims: { "1": tx(3) }, reclaims: {}, fixes: {} };
const lines = (r: Run, t = txs) => receiptCsv(r, t, "testnet").trimEnd().split("\r\n");

describe("receiptCsv", () => {
  it("writes exact amounts, the round's own rate, and the transaction that moved each prize", () => {
    const [head, first, claimed] = lines(
      run([entry(0, {}), entry(1, { usdCents: 3000n, stroops: 5n, status: "claimed", destination: { kind: "claim", pubkeyHex: "00" }, claimTo: C, claimedAt: 1_798_318_860 })], [receipt([0], 11560787500000n), receipt([1], 10000000000000n)]),
    );
    expect(head).toBe("run,winner,usd,xlm,status,usd_per_xlm,round,paid_at,sent_to,claimed_to,claimed_at,transaction,link,network,contract");
    expect(first).toContain(`1001,w0,50.00,432.4964845,paid,0.11560787500000,1,2026-12-26T21:00:00.000Z,${G},,,${tx(1)},https://stellar.expert/explorer/testnet/tx/${tx(1)},testnet,C`);
    expect(claimed).toContain(`1001,w1,30.00,0.0000005,claimed,0.10000000000000,2,2026-12-26T21:00:00.000Z,claim link,${C},2026-12-26T21:01:00.000Z,${tx(3)},`);
  });

  it("invents nothing for a winner who wasn't paid or a transaction it couldn't find", () => {
    const [, paid, unpaid] = lines(run([entry(0, {}), entry(1, { status: "pending", stroops: 0n })], [receipt([0], 1n)]), { ...txs, pays: [], pay: undefined });
    expect(paid).toMatch(/,,,,,testnet,C/);
    expect(unpaid).toContain(`w1,50.00,,not paid,,,,${G},,,,,testnet,`);
  });

  it("can't smuggle a formula or a broken row into a spreadsheet", () => {
    const [, a, b] = lines(run([entry(0, { label: '=HYPERLINK("http://x","y")' }), entry(1, { label: "Ada, the first" })], [receipt([0, 1], 1n)]));
    expect(a).toContain(`1001,"'=HYPERLINK(""http://x"",""y"")",50.00`);
    expect(b).toContain('1001,"Ada, the first",50.00');
    // Some spreadsheets split on semicolons instead.
    expect(lines(run([entry(0, { label: "x;=1+1" })], [receipt([0], 1n)]))[1]).toContain('"x;=1+1"');
  });

  it("marks a held prize as unclaimed and carries no claim link", () => {
    const text = receiptCsv(run([entry(0, { status: "held", destination: { kind: "claim", pubkeyHex: "ab".repeat(32) } })], [receipt([0], 1n)]), txs, "testnet");
    expect(text).toContain("waiting to be claimed");
    expect(text).not.toContain("/c/");
    expect(text).not.toContain("abab");
  });
});
