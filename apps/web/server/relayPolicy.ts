import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { CLAIM_ACCOUNT_WASM_HASH } from "../src/constants";
import { deployment } from "../src/deployment";

/**
 * The relayer key pays network fees, so it only sponsors what a winner needs:
 *   1. creating the passkey smart account,
 *   2. that account claiming a prize from this Purse contract,
 *   3. that account sending its XLM on.
 * Everything else is refused before it reaches the relayer.
 */
export function isSponsoredCall(funcBase64: string): boolean {
  try {
    const func = xdr.HostFunction.fromXdr(funcBase64, "base64");
    if (func.type === "hostFunctionTypeCreateContractV2") {
      const { executable } = func.createContractV2;
      return executable.type === "contractExecutableWasm" && Buffer.from(executable.wasmHash.value).toString("hex") === CLAIM_ACCOUNT_WASM_HASH;
    }
    if (func.type !== "hostFunctionTypeInvokeContract") return false;

    const { contractAddress, functionName, args } = func.invokeContract;
    const contract = Address.fromScAddress(contractAddress).toString();
    const name = Buffer.from(functionName.bytes).toString("utf8");
    if (name === "execute" && args.length === 3) {
      return scValToNative(args[0]) === deployment.contractId && scValToNative(args[1]) === "claim";
    }
    if (name === "transfer" && args.length === 3) {
      return contract === deployment.xlmSac && String(scValToNative(args[0])).startsWith("C");
    }
    return false;
  } catch {
    return false;
  }
}
