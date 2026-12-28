import { readAccount } from "./account";

/** XLM an ordinary wallet can spend, or `missing` when the account isn't on testnet yet. */
export type WalletFunds = { state: "missing" } | { state: "ready"; spendable: bigint };

export async function walletFunds(address: string): Promise<WalletFunds> {
  const account = await readAccount(address);
  return account ? { state: "ready", spendable: account.spendable } : { state: "missing" };
}
