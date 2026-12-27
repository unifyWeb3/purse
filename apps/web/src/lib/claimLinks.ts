import type { Entry } from "@purse/client";
import { claimSecretMatchesPubkey } from "./claim";

const links = new Map<string, string>();

function key(runId: bigint | string | number, entryIndex: number): string {
  return `${String(runId)}:${entryIndex}`;
}

/** Turn a same-origin path (with fragment) into an absolute URL for copying. */
export function absoluteAppUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  if (typeof window === "undefined") return pathOrUrl;
  const path = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${window.location.origin}${path}`;
}

export function buildClaimLink(runId: bigint | string | number, entryIndex: number, secret: string): string {
  return absoluteAppUrl(`/c/${String(runId)}/${entryIndex}#${secret}`);
}

/**
 * Remember claim links created in this tab for the current session only.
 * They live in memory (never localStorage/sessionStorage) because the URL
 * fragment is a bearer secret.
 */
export function rememberClaimLink(runId: bigint | string | number, entryIndex: number, link: string): void {
  links.set(key(runId, entryIndex), absoluteAppUrl(link));
}

export function getClaimLink(runId: bigint | string | number, entryIndex: number): string | null {
  return links.get(key(runId, entryIndex)) ?? null;
}

/**
 * The link for a prize, but only while its key is the one the contract accepts. The
 * organizer may have replaced it in another tab, and the old link then claims nothing.
 */
export function claimLinkFor(runId: bigint | string | number, entry: Pick<Entry, "index" | "destination">): string | null {
  const link = getClaimLink(runId, entry.index);
  if (!link || entry.destination.kind !== "claim") return null;
  return claimSecretMatchesPubkey(link.split("#")[1] ?? "", entry.destination.pubkeyHex) ? link : null;
}

type ClaimPrize = Pick<Entry, "index" | "destination">;

/**
 * Take back a link the organizer saved earlier, after a reload cleared this tab's copy.
 * Only the link the contract accepts now is taken; a replaced one claims nothing.
 */
export function restoreClaimLink(runId: bigint | string | number, entry: ClaimPrize, pasted: string): boolean {
  const secret = pasted.trim().split("#")[1] ?? "";
  if (entry.destination.kind !== "claim" || !claimSecretMatchesPubkey(secret, entry.destination.pubkeyHex)) return false;
  rememberClaimLink(runId, entry.index, buildClaimLink(runId, entry.index, secret));
  return true;
}

/**
 * May these claim prizes be paid? Ticking "I've saved it" is not enough: the link may have
 * been replaced in another tab, and then the saved one is dead. So this tab must also hold
 * the link the contract accepts, for every prize in the round.
 */
export function canFundClaims(runId: bigint | string | number, entries: ClaimPrize[], saidSaved: boolean): boolean {
  return entries.length === 0 || (saidSaved && entries.every((e) => claimLinkFor(runId, e) !== null));
}
