/**
 * Transactions the wallet has signed and the network hasn't confirmed yet. Kept in this
 * browser so that a reload, or another tab, waits for the answer instead of doing it again.
 * Holds public transaction hashes only.
 */
export interface SignedTx {
  hash: string;
  /** Last moment the network accepts it, in unix seconds; null when it has no limit. */
  validUntil: number | null;
}
export type PendingTx = SignedTx & ({ kind: "save" } | { kind: "pay"; runId: string });

const KEY = "purse.pending-tx.v1";

function read(): PendingTx[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(list)) return [];
    return (list as Partial<PendingTx>[]).filter(
      (t): t is PendingTx => typeof t?.hash === "string" && /^[0-9a-f]{64}$/.test(t.hash) && (t.kind === "save" || (t.kind === "pay" && typeof t.runId === "string")) && (t.validUntil === null || typeof t.validUntil === "number"),
    );
  } catch {
    return [];
  }
}

function write(list: PendingTx[]): void {
  try {
    if (list.length > 0) localStorage.setItem(KEY, JSON.stringify(list.slice(-20)));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is off: this tab still waits for its own transactions.
  }
}

export const addPending = (tx: PendingTx): void => write([...read().filter((t) => t.hash !== tx.hash), tx]);
export const removePending = (hash: string): void => write(read().filter((t) => t.hash !== hash));
export const pendingSave = (): PendingTx | null => read().find((t) => t.kind === "save") ?? null;
export const pendingPayment = (runId: bigint): PendingTx | null => read().find((t) => t.kind === "pay" && t.runId === String(runId)) ?? null;
