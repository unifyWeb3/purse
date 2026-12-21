/**
 * Protocol constants from the Gate 1 passkey spike / contract-api.md §5.
 * These are public testnet identifiers, not secrets. The contract ID, RPC URL,
 * network passphrase and native XLM SAC all come from deployments/testnet.json.
 */
export const CLAIM_ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
export const WEBAUTHN_VERIFIER_ADDRESS =
  "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";

/** Testnet explorer used for every transaction / contract / account link. */
export const EXPLORER_BASE = "https://stellar.expert/explorer/testnet";

/** Public StellarExpert Open Directory URL for the memo-required tag. */
export const MEMO_DIRECTORY_FALLBACK_URL =
  "https://stellar.expert/explorer/directory?tag[]=memo-required";

/** Smart-account kit relayer proxy route (same-origin server function). */
export const RELAYER_PROXY_URL = "/api/send";

/** Local-storage key for the last known transaction hashes (never claim secrets). */
export const TX_STORE_KEY = "purse.tx-hashes.v1";
