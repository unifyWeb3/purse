import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { purseContracts, retryRead } from "@purse/client";
import { CLAIM_ACCOUNT_WASM_HASH, WEBAUTHN_VERIFIER_ADDRESS } from "../src/constants";
import { deployment } from "../src/deployment";

/** Hex code hash of a contract, or null if it does not exist or is not a Wasm contract. */
export type CodeHashOf = (contractId: string) => Promise<string | null>;

/** A public key (65 bytes) and the credential's ID, which WebAuthn limits to 1,023. */
const MAX_PASSKEY_BYTES = 65 + 1_023;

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
 *   1. creating the passkey smart account: one passkey and nothing else, because the account's
 *      constructor calls any policy contract it is given, and we would pay for that code too,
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
      const { executable, constructorArgs } = func.createContractV2;
      const known = executable.type === "contractExecutableWasm" && hex(executable.wasmHash.value) === CLAIM_ACCOUNT_WASM_HASH;
      return known && isOnePasskey(constructorArgs.map((arg) => scValToNative(arg))) ? "new account" : null;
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

/** Constructor arguments (signers, policies) for an account opened by a single passkey, without policies. */
function isOnePasskey([signers, policies, ...rest]: unknown[]): boolean {
  if (rest.length > 0 || !Array.isArray(signers) || signers.length !== 1 || !Array.isArray(signers[0])) return false;
  const [kind, verifier, key] = signers[0] as unknown[];
  const noPolicies = !!policies && typeof policies === "object" && Object.keys(policies).length === 0;
  return noPolicies && kind === "External" && verifier === WEBAUTHN_VERIFIER_ADDRESS && key instanceof Uint8Array && key.length <= MAX_PASSKEY_BYTES;
}
