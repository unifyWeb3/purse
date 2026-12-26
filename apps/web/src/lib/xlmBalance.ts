import { Asset, rpc } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";

/** XLM held by an account or contract address, in stroops. */
export async function xlmBalance(address: string): Promise<bigint> {
  const server = new rpc.Server(deployment.rpcUrl);
  const res = await server.getAssetBalance(address, Asset.native(), deployment.networkPassphrase);
  return BigInt(res.balanceEntry?.amount ?? "0");
}
