import { FIRST_LOCK_ID } from "@purse/client/clasp";
import { deployment } from "../deployment";
import { ballotSecrets } from "./ballotSecrets";

/** The locks this browser made or judged, so Home can show them. Lock numbers are public; nothing secret is kept. */
export interface LocalLock {
  id: string;
  role: "sponsor" | "judge";
}

const KEY = `purse.locks.v1.${deployment.clasp.contractId}`;
const MAX = 50;

const isLock = (l: Partial<LocalLock> | null): l is LocalLock => typeof l?.id === "string" && /^\d{1,19}$/.test(l.id) && (l.role === "sponsor" || l.role === "judge");

function kept(): LocalLock[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter(isLock) : [];
  } catch {
    return [];
  }
}

export function rememberLock(id: bigint | string | number, role: LocalLock["role"]): void {
  const lock = { id: String(id), role };
  if (!isLock(lock)) return;
  const before = kept();
  // Who made it stays known when the same person then scores in it.
  if (before.some((l) => l.id === lock.id && l.role === "sponsor")) lock.role = "sponsor";
  try {
    localStorage.setItem(KEY, JSON.stringify([lock, ...before.filter((l) => l.id !== lock.id)].slice(0, MAX)));
  } catch {
    // Storage can be full or off. The lock's own link still works.
  }
}

/** Newest lock first. A seat this device has scored from counts, even if nothing else remembered it. */
export function localLocks(): LocalLock[] {
  const scored = ballotSecrets().flatMap((s) => (s.sheet ? [{ id: s.sheet.lockId, role: "judge" as const }] : []));
  const all = new Map<string, LocalLock>();
  // Lower numbers are locks of the first contract, which the app no longer reads.
  for (const l of [...kept(), ...scored.filter(isLock).filter((l) => BigInt(l.id) >= FIRST_LOCK_ID)]) if (!all.has(l.id)) all.set(l.id, l);
  return [...all.values()].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1)).slice(0, MAX);
}
