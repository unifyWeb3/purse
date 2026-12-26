import { Asset, rpc } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";

/** XLM held by an account or contract address, in stroops. */
export async function xlmBalance(address: string): Promise<bigint> {
  const server = new rpc.Server(deployment.rpcUrl);
  const res = await server.getAssetBalance(address, Asset.native(), deployment.networkPassphrase);
  return BigInt(res.balanceEntry?.amount ?? "0");
}

/**
 * The passkey kit takes amounts as a JavaScript number, the only place in Purse that
 * does. Refuse rather than round if a balance can't be written exactly that way.
 */
export function stroopsToKitAmount(stroops: bigint): number {
  const amount = Number(stroops) / 10_000_000;
  const [whole, fraction = ""] = String(amount).split(".");
  if (!/^\d+$/.test(whole + fraction) || fraction.length > 7 || BigInt(whole + fraction.padEnd(7, "0")) !== stroops) {
    throw new RangeError("Amount can't be sent exactly");
  }
  return amount;
}
