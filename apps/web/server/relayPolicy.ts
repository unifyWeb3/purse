import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { purseContracts, retryRead } from "@purse/client";
import { CLAIM_ACCOUNT_WASM_HASH } from "../src/constants";
import { deployment } from "../src/deployment";

/** Hex code hash of a contract, or null if it does not exist or is not a Wasm contract. */
export type CodeHashOf = (contractId: string) => Promise<string | null>;

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

export const codeHashOnChain: CodeHashOf = (contractId) =>
  retryRead(async () => {
    try {
      const server = new rpc.Server(deployment.rpcUrl);
      const entry = await server.getContractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance(), rpc.Durability.Persistent);
      if (entry.val.type !== "contractData" || entry.val.contractData.val.type !== "scvContractInstance") return null;
      const { executable } = entry.val.contractData.val.instance;
      return executable.type === "contractExecutableWasm" ? hex(executable.wasmHash.value) : null;
    } catch (e) {
      if ((e as { code?: unknown }).code === 404) return null;
      throw e;
    }
  });

/**
 * The relayer key pays network fees, so it only sponsors what a winner needs:
 *   1. creating the passkey smart account,
 *   2. that account claiming a prize from a Purse contract (this one or an earlier one),
 *   3. that account sending its XLM on.
 * For 2 and 3 the acting contract must run the passkey account's code, not just look
 * like one. Everything else is refused before it reaches the relayer.
 */
export async function isSponsoredCall(funcBase64: string, codeHashOf: CodeHashOf = codeHashOnChain): Promise<boolean> {
  const actor = actingAccount(funcBase64);
  if (actor === null) return false;
  return actor === "new account" || (await codeHashOf(actor)) === CLAIM_ACCOUNT_WASM_HASH;
}

/** Which contract acts in a call we would sponsor; null when the call itself is not allowed. */
function actingAccount(funcBase64: string): string | null {
  try {
    const func = xdr.HostFunction.fromXdr(funcBase64, "base64");
    if (func.type === "hostFunctionTypeCreateContractV2") {
      const { executable } = func.createContractV2;
      return executable.type === "contractExecutableWasm" && hex(executable.wasmHash.value) === CLAIM_ACCOUNT_WASM_HASH ? "new account" : null;
    }
    if (func.type !== "hostFunctionTypeInvokeContract") return null;

    const { contractAddress, functionName, args } = func.invokeContract;
    const contract = Address.fromScAddress(contractAddress).toString();
    const name = Buffer.from(functionName.bytes).toString("utf8");
    if (args.length !== 3) return null;
    if (name === "execute" && purseContracts.some((c) => c.contractId === scValToNative(args[0])) && scValToNative(args[1]) === "claim") return contract;
    if (name === "transfer" && contract === deployment.xlmSac) {
      const from = String(scValToNative(args[0]));
      return from.startsWith("C") ? from : null;
    }
    return null;
  } catch {
    return null;
  }
}
