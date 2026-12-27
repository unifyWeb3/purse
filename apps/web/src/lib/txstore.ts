import { contractForRun, purseContracts } from "@purse/client";
import { TX_STORE_PREFIX } from "../constants";
import { isTxHash } from "./explorer";

/**
 * Browser-local transaction hashes. The contract stores receipts in state but
 * transaction hashes are not part of the stored receipt, so the browser that
 * submitted a transaction remembers its hash to show explorer links later.
 * Never stores secrets, claim links, signatures or wallet keys.
 */
export interface RunTxRecord {
  create?: string;
  /** Latest payment transaction. */
  pay?: string;
  /** Payment transactions of every round this browser submitted, oldest to newest. */
  pays?: string[];
  /** Refusal transactions (one per refused pay attempt), oldest to newest known. */
  refusalTxs?: string[];
  /** Claim transaction hashes keyed by entry index. */
  claims?: Record<string, string>;
  /** Reclaim transaction hashes keyed by entry index. */
  reclaims?: Record<string, string>;
  /** Address fixes by entry index: the transaction and the address it replaced. */
  fixes?: Record<string, AddressFix>;
}

export interface AddressFix {
  tx: string;
  from: string;
}

/** One store per contract. Run numbers are never reused, but a copy of the app may point at another contract. */
const storeKey = (runId: bigint | string | number) => `${TX_STORE_PREFIX}${contractForRun(runId).contractId}`;

type TxStore = Record<string, RunTxRecord>;

function storageAvailable(): boolean {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    return false;
  }
}

function readAll(storageKey: string): TxStore {
  if (!storageAvailable()) return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as TxStore;
  } catch {
    return {};
  }
}

function writeAll(storageKey: string, store: TxStore): void {
  if (!storageAvailable()) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(store));
  } catch {
    // Local storage can be full or disabled; explorer links are best-effort.
  }
}

export function getLocalRunTxs(runId: bigint | string | number): RunTxRecord {
  const record = readAll(storeKey(runId))[String(runId)];
  if (!record || typeof record !== "object") return {};
  return {
    create: isTxHash(record.create) ? record.create : undefined,
    pay: isTxHash(record.pay) ? record.pay : undefined,
    pays: Array.isArray(record.pays) ? record.pays.filter(isTxHash) : [],
    refusalTxs: Array.isArray(record.refusalTxs) ? record.refusalTxs.filter(isTxHash) : [],
    claims: filterHashMap(record.claims),
    reclaims: filterHashMap(record.reclaims),
    fixes: filterFixes(record.fixes),
  };
}

function filterFixes(value: unknown): Record<string, AddressFix> {
  const out: Record<string, AddressFix> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value as Record<string, Partial<AddressFix> | null>)) {
    if (v && isTxHash(v.tx) && typeof v.from === "string") out[k] = { tx: v.tx, from: v.from };
  }
  return out;
}

function filterHashMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isTxHash(v)) out[k] = v;
  }
  return out;
}

function mutate(runId: bigint | string | number, fn: (record: RunTxRecord) => void): void {
  const all = readAll(storeKey(runId));
  const key = String(runId);
  const existing = all[key] && typeof all[key] === "object" ? all[key] : {};
  const record: RunTxRecord = {
    create: existing.create,
    pay: existing.pay,
    pays: Array.isArray(existing.pays) ? existing.pays.slice() : [],
    refusalTxs: Array.isArray(existing.refusalTxs) ? existing.refusalTxs.slice() : [],
    claims: { ...(existing.claims ?? {}) },
    reclaims: { ...(existing.reclaims ?? {}) },
    fixes: { ...(existing.fixes ?? {}) },
  };
  fn(record);
  all[key] = record;
  writeAll(storeKey(runId), all);
}

export function recordRunTx(runId: bigint | string | number, hash: string): void {
  if (!isTxHash(hash)) return;
  mutate(runId, (record) => {
    record.create = hash;
  });
}

export function recordPayTx(runId: bigint | string | number, hash: string): void {
  if (!isTxHash(hash)) return;
  mutate(runId, (record) => {
    record.pay = hash;
    const list = record.pays ?? [];
    if (!list.includes(hash)) list.push(hash);
    record.pays = list;
  });
}

export function recordRefusalTx(runId: bigint | string | number, hash: string): void {
  if (!isTxHash(hash)) return;
  mutate(runId, (record) => {
    const list = record.refusalTxs ?? [];
    if (!list.includes(hash)) list.push(hash);
    record.refusalTxs = list;
  });
}

export function recordClaimTx(runId: bigint | string | number, entryIndex: number, hash: string): void {
  if (!isTxHash(hash)) return;
  mutate(runId, (record) => {
    record.claims = { ...(record.claims ?? {}), [String(entryIndex)]: hash };
  });
}

export function recordReclaimTx(runId: bigint | string | number, entryIndex: number, hash: string): void {
  if (!isTxHash(hash)) return;
  mutate(runId, (record) => {
    record.reclaims = { ...(record.reclaims ?? {}), [String(entryIndex)]: hash };
  });
}

export function recordFixTx(runId: bigint | string | number, entryIndex: number, hash: string, from: string): void {
  if (!isTxHash(hash)) return;
  mutate(runId, (record) => {
    record.fixes = { ...(record.fixes ?? {}), [String(entryIndex)]: { tx: hash, from } };
  });
}

/** Runs created in this browser, newest first, on this contract and earlier ones. */
export function localRunIds(): string[] {
  const ids = purseContracts.flatMap((c) => Object.entries(readAll(`${TX_STORE_PREFIX}${c.contractId}`)).flatMap(([id, r]) => (/^\d+$/.test(id) && r && isTxHash(r.create) ? [id] : [])));
  return ids.sort((a, b) => (BigInt(a) < BigInt(b) ? 1 : -1));
}
