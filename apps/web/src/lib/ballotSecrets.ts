import { ballotKeys, newBallotSecret, type BallotKeys } from "@purse/client/ballot";

/** A sealed sheet as this device keeps it, with the scores only it knows. */
export interface KeptSheet {
  lockId: string;
  sheetHex: string;
  scores: number[];
}

/**
 * The secrets this device seals scores with, one for each judge code it made. A secret never leaves
 * the device, seals one sheet, and can't be replaced: without it nobody can score from this seat.
 */
export interface BallotSecret {
  secretHex: string;
  /** The public keys that belong to it, as the lock has them. */
  keysHex: string;
  passkeyHex: string;
  /** The sheet that was sealed with it. Sealing other scores with the same secret would give the difference away, so this one is sent again. */
  sheet?: KeptSheet;
  /** The judges this device has taken out of its sheet. Taking out others as well would open a sheet: see SECURITY.md. */
  tookOut?: number[];
}

/** A code holds keys for this many entries. The contract takes up to 16. */
export const CODE_ENTRIES = 8;
const STORE = "purse.ballot-secrets.v1";

export function ballotSecrets(): BallotSecret[] {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? "[]") as unknown;
    return Array.isArray(kept) ? kept.filter((k): k is BallotSecret => /^[0-9a-f]{64}$/.test(k?.secretHex) && /^(?:[0-9a-f]{128})+$/.test(k?.keysHex) && typeof k?.passkeyHex === "string") : [];
  } catch {
    return [];
  }
}

const keep = (all: BallotSecret[]) => localStorage.setItem(STORE, JSON.stringify(all.slice(0, 50)));

/** New keys for this passkey. Throws when the browser won't keep the secret: a code without it is a seat nobody can fill. */
export function makeBallotKeys(passkeyHex: string): BallotKeys {
  const secretHex = newBallotSecret();
  const ballot = ballotKeys(secretHex, passkeyHex, CODE_ENTRIES);
  keep([{ secretHex, keysHex: ballot.keysHex, passkeyHex }, ...ballotSecrets()]);
  if (!secretFor(ballot.keysHex)) throw new Error("this browser doesn't keep data");
  return ballot;
}

export const secretFor = (keysHex: string): BallotSecret | null => ballotSecrets().find((s) => s.keysHex === keysHex) ?? null;

/**
 * Kept before it is sent, so that whatever happens to the answer, the same sheet goes out again. The
 * first one wins, also when another tab was quicker: what comes back is the sheet to send.
 */
export function keepSheet(keysHex: string, sheet: KeptSheet): KeptSheet {
  const first = secretFor(keysHex)?.sheet;
  if (first) return first;
  keep(ballotSecrets().map((s) => (s.keysHex === keysHex ? { ...s, sheet } : s)));
  const written = secretFor(keysHex)?.sheet;
  if (!written) throw new Error("this browser doesn't keep data");
  return written;
}

/**
 * Asked before a cover is made, and written down before it leaves the device. True the first time and
 * for the same judges again. Never for other ones, because the difference between two covers is a mask.
 */
export function mayTakeOut(keysHex: string, missing: number[]): boolean {
  const before = secretFor(keysHex)?.tookOut;
  if (before) return before.join() === missing.join();
  keep(ballotSecrets().map((s) => (s.keysHex === keysHex ? { ...s, tookOut: missing } : s)));
  return secretFor(keysHex)?.tookOut?.join() === missing.join();
}
