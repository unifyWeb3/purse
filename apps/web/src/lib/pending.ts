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
export type PendingSave = SignedTx & { kind: "save" };
/** `entries` are the winners it pays, by index. */
export type PendingPayment = SignedTx & { kind: "pay"; runId: string; entries: number[] };
type PendingTx = PendingSave | PendingPayment;

const KEY = "purse.pending-tx.v1";

function valid(t: Partial<PendingPayment> | Partial<PendingSave> | null): t is PendingTx {
  if (!t || typeof t.hash !== "string" || !/^[0-9a-f]{64}$/.test(t.hash) || !(t.validUntil === null || typeof t.validUntil === "number")) return false;
  return t.kind === "save" || (t.kind === "pay" && typeof t.runId === "string" && Array.isArray(t.entries) && t.entries.every((i) => Number.isInteger(i)));
}

function read(): PendingTx[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as Parameters<typeof valid>[0][]).filter(valid) : [];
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
export const pendingSave = (): PendingSave | null => read().find((t): t is PendingSave => t.kind === "save") ?? null;
export const pendingPayment = (runId: bigint): PendingPayment | null => read().find((t): t is PendingPayment => t.kind === "pay" && t.runId === String(runId)) ?? null;
