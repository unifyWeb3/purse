/**
 * OpenZeppelin smart-account contracts on testnet, used for the passkey claim.
 * These are public testnet identifiers, not secrets. The contract ID, RPC URL,
 * network passphrase and native XLM SAC all come from deployments/testnet.json.
 */
export const CLAIM_ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
export const WEBAUTHN_VERIFIER_ADDRESS =
  "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";

/** Testnet explorer used for every transaction / contract / account link. */
export const EXPLORER_BASE = "https://stellar.expert/explorer/testnet";

/** Smart-account kit relayer proxy route (same-origin server function). */
export const RELAYER_PROXY_URL = "/api/send";

/** Local-storage key prefix for known transaction hashes (never claim secrets). One store per contract. */
export const TX_STORE_PREFIX = "purse.tx-hashes.v2.";

/** Winners paid in one transaction. Keeps the receipt event well inside the network's size limit. */
export const MAX_WINNERS_PER_ROUND = 20;
