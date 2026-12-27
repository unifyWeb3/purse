import { deployment } from "../deployment";
import { STROOPS_PER_XLM } from "./format";

/** XLM an ordinary wallet can spend, or `missing` when the account isn't on testnet yet. */
export type WalletFunds = { state: "missing" } | { state: "ready"; spendable: bigint };

const stroops = (xlm: string): bigint => {
  const [whole, frac = ""] = xlm.split(".");
  return BigInt(whole) * STROOPS_PER_XLM + BigInt(frac.padEnd(7, "0").slice(0, 7));
};

/**
 * Stellar keeps part of every account locked: half an XLM for the account, twice, and for
 * each thing it owns. Showing the full balance would promise money that can't be sent.
 */
export async function walletFunds(address: string, fetchImpl: typeof fetch = fetch): Promise<WalletFunds> {
  const res = await fetchImpl(`${deployment.horizonUrl}/accounts/${encodeURIComponent(address)}`, { headers: { Accept: "application/json" } });
  if (res.status === 404) return { state: "missing" };
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const a = (await res.json()) as {
    subentry_count: number;
    num_sponsoring?: number;
    num_sponsored?: number;
    balances: Array<{ asset_type: string; balance: string; selling_liabilities?: string }>;
  };
  const native = a.balances.find((b) => b.asset_type === "native");
  if (!native) throw new Error("Horizon returned no XLM balance");
  const entries = 2 + a.subentry_count + (a.num_sponsoring ?? 0) - (a.num_sponsored ?? 0);
  const spendable = stroops(native.balance) - stroops(native.selling_liabilities ?? "0") - (BigInt(entries) * STROOPS_PER_XLM) / 2n;
  return { state: "ready", spendable: spendable > 0n ? spendable : 0n };
}
