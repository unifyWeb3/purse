import { Keypair, rpc, xdr } from "@stellar/stellar-sdk";
import { retryRead } from "@purse/client";
import { deployment } from "../deployment";
import { STROOPS_PER_XLM } from "./format";

/** What Purse needs to know about a wallet. */
export interface Account {
  /** XLM it can send: Stellar keeps half an XLM locked for the account, twice, and for each thing it owns. */
  spendable: bigint;
  /** SEP-29: the account itself asks for a memo, which exchanges do. */
  memoRequired: boolean;
}

const MEMO_FLAG = "config.memo_required";
const WAITS_MS = [400, 1_200] as const;

function spendable(balance: bigint, selling: bigint, reserves: number): bigint {
  const free = balance - selling - (BigInt(reserves) * STROOPS_PER_XLM) / 2n;
  return free > 0n ? free : 0n;
}

/** The account and, if it has one, its memo flag, as the ledger stores them. */
export function accountFromLedger(entries: xdr.LedgerEntryData[]): Account | null {
  const account = entries.find((e) => e.type === "account")?.account;
  if (!account) return null;
  const flag = entries.find((e) => e.type === "data")?.data.dataValue.value;
  const v1 = account.ext.type === "v1" ? account.ext.v1 : null;
  const v2 = v1?.ext.type === "v2" ? v1.ext.v2 : null;
  return {
    spendable: spendable(account.balance, v1?.liabilities.selling ?? 0n, 2 + account.numSubEntries + (v2?.numSponsoring ?? 0) - (v2?.numSponsored ?? 0)),
    memoRequired: flag !== undefined && new TextDecoder().decode(flag) === "1",
  };
}

async function fromRpc(address: string): Promise<Account | null> {
  const accountId = Keypair.fromPublicKey(address).xdrAccountId();
  const { entries } = await new rpc.Server(deployment.rpcUrl).getLedgerEntries(
    xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId })),
    xdr.LedgerKey.data(new xdr.LedgerKeyData({ accountId, dataName: MEMO_FLAG })),
  );
  return accountFromLedger(entries.map((e) => e.val));
}

const stroops = (xlm: string): bigint => {
  const [whole, frac = ""] = xlm.split(".");
  return BigInt(whole) * STROOPS_PER_XLM + BigInt(frac.padEnd(7, "0").slice(0, 7));
};

interface HorizonAccount {
  subentry_count: number;
  num_sponsoring?: number;
  num_sponsored?: number;
  balances: Array<{ asset_type: string; balance: string; selling_liabilities?: string }>;
  data?: Record<string, string>;
}

export function accountFromHorizon(a: HorizonAccount): Account {
  const native = a.balances.find((b) => b.asset_type === "native");
  if (!native) throw new Error("Horizon returned no XLM balance");
  return {
    spendable: spendable(stroops(native.balance), stroops(native.selling_liabilities ?? "0"), 2 + a.subentry_count + (a.num_sponsoring ?? 0) - (a.num_sponsored ?? 0)),
    memoRequired: a.data?.[MEMO_FLAG] === "MQ==",
  };
}

async function fromHorizon(address: string): Promise<Account | null> {
  const res = await fetch(`${deployment.horizonUrl}/accounts/${encodeURIComponent(address)}`, { headers: { Accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  return accountFromHorizon((await res.json()) as HorizonAccount);
}

type Source = (address: string) => Promise<Account | null>;

/**
 * Look a wallet up; null when it doesn't exist yet. Two services can answer, and one being down must not
 * stop a payment: on 28 December Horizon failed on every account for a while, and only RPC knew them.
 */
export async function readAccount(address: string, sources: readonly Source[] = [fromRpc, fromHorizon], waitsMs: readonly number[] = WAITS_MS): Promise<Account | null> {
  let failure: unknown;
  for (const source of sources) {
    try {
      return await retryRead(() => source(address), waitsMs);
    } catch (e) {
      failure = e;
    }
  }
  throw failure;
}
