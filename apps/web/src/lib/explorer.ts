import { EXPLORER_BASE } from "../constants";

const HEX_64 = /^[0-9a-fA-F]{64}$/;
const CONTRACT_ID = /^C[A-Z2-7]{55}$/;
const ACCOUNT_ID = /^[GC][A-Z2-7]{55}$/;

export function isTxHash(value: unknown): value is string {
  return typeof value === "string" && HEX_64.test(value);
}

/** Explorer link for a confirmed transaction, or null if the hash is unusable. */
export function txExplorerUrl(hash: string | null | undefined): string | null {
  if (!isTxHash(hash)) return null;
  return `${EXPLORER_BASE}/tx/${hash}`;
}

export function contractExplorerUrl(contractId: string | null | undefined): string | null {
  if (typeof contractId !== "string" || !CONTRACT_ID.test(contractId)) return null;
  return `${EXPLORER_BASE}/contract/${contractId}`;
}

/** Stellar Expert account page (works for G… accounts; smart accounts use contractUrl). */
export function accountExplorerUrl(address: string | null | undefined): string | null {
  if (typeof address !== "string" || !ACCOUNT_ID.test(address)) return null;
  return `${EXPLORER_BASE}/account/${address}`;
}

/** Link to the public receipt for a run id. */
export function receiptPath(runId: bigint | number | string): string {
  return `/r/${String(runId)}`;
}
