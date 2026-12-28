import { Keypair, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { accountFromHorizon, accountFromLedger, readAccount, type Account } from "./account";

const horizon = { subentry_count: 2, num_sponsoring: 1, num_sponsored: 0, balances: [{ asset_type: "native", balance: "100.0000001", selling_liabilities: "10.0000000" }] };

function ledger(balance: bigint, selling: bigint, numSubEntries: number, numSponsoring: number, flag?: string): xdr.LedgerEntryData[] {
  const accountId = Keypair.random().xdrAccountId();
  const v2 = new xdr.AccountEntryExtensionV2({ numSponsored: 0, numSponsoring, signerSponsoringIDs: [], ext: xdr.AccountEntryExtensionV2Ext.v0() });
  const v1 = new xdr.AccountEntryExtensionV1({ liabilities: new xdr.Liabilities({ buying: 0n, selling }), ext: xdr.AccountEntryExtensionV1Ext.v2(v2) });
  const account = new xdr.AccountEntry({ accountId, balance, seqNum: 1n, numSubEntries, inflationDest: null, flags: 0, homeDomain: "", thresholds: new Uint8Array(4), signers: [], ext: xdr.AccountEntryExt.v1(v1) });
  const data = flag === undefined ? [] : [xdr.LedgerEntryData.data(new xdr.DataEntry({ accountId, dataName: "config.memo_required", dataValue: new TextEncoder().encode(flag), ext: xdr.DataEntryExt.v0() }))];
  return [xdr.LedgerEntryData.account(account), ...data];
}

describe("what a wallet can send", () => {
  it("leaves out the reserve and XLM promised to offers, and is the same from both services", () => {
    expect(accountFromHorizon(horizon)).toEqual({ spendable: 875_000_001n, memoRequired: false });
    expect(accountFromLedger(ledger(1_000_000_001n, 100_000_000n, 2, 1))).toEqual({ spendable: 875_000_001n, memoRequired: false });
  });

  it("is never less than nothing", () => {
    expect(accountFromLedger(ledger(10_000_000n, 0n, 2, 1))?.spendable).toBe(0n);
    expect(accountFromHorizon({ ...horizon, balances: [{ asset_type: "native", balance: "1.0000000" }] }).spendable).toBe(0n);
  });
});

describe("a wallet that asks for a memo", () => {
  it("is known from both services", () => {
    expect(accountFromLedger(ledger(1n, 0n, 0, 0, "1"))?.memoRequired).toBe(true);
    expect(accountFromLedger(ledger(1n, 0n, 0, 0, "0"))?.memoRequired).toBe(false);
    expect(accountFromHorizon({ ...horizon, data: { "config.memo_required": "MQ==" } }).memoRequired).toBe(true);
  });
});

describe("looking a wallet up", () => {
  const found: Account = { spendable: 5n, memoRequired: false };
  const down = async (): Promise<Account | null> => { throw new Error("500"); };

  // On 28 December Horizon failed on every account, and the address check had nobody else to ask.
  it("asks the other service when the first is down", async () => {
    expect(await readAccount("G", [down, async () => found], [1])).toEqual(found);
  });

  it("asks again when a question is dropped, and takes a missing account at its word", async () => {
    let asked = 0;
    const blip = async () => { if (++asked < 3) throw new TypeError("fetch failed"); return found; };
    expect(await readAccount("G", [blip, down], [1, 1])).toEqual(found);
    expect(await readAccount("G", [async () => null, async () => found], [1])).toBeNull();
  });

  it("fails when nobody answers, so that it is never taken for a missing account", async () => {
    await expect(readAccount("G", [down, down], [1])).rejects.toThrow("500");
  });

  it("finds nothing in the ledger for an account that doesn't exist", () => {
    expect(accountFromLedger([])).toBeNull();
  });
});
