import type { SmartAccountKit } from "smart-account-kit";
import { CLAIM_ACCOUNT_WASM_HASH, RELAYER_PROXY_URL, WEBAUTHN_VERIFIER_ADDRESS } from "../constants";
import { deployment } from "../deployment";

/** The passkey wallet client. Loaded on demand because it is large and only winners need it. */
export async function createPasskeyKit(): Promise<SmartAccountKit> {
  const { SmartAccountKit, IndexedDBStorage } = await import("smart-account-kit");
  return new SmartAccountKit({
    rpcUrl: deployment.rpcUrl,
    networkPassphrase: deployment.networkPassphrase,
    accountWasmHash: CLAIM_ACCOUNT_WASM_HASH,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER_ADDRESS,
    relayerUrl: RELAYER_PROXY_URL,
    storage: new IndexedDBStorage(),
    indexerUrl: false,
    rpName: "Purse",
  });
}
