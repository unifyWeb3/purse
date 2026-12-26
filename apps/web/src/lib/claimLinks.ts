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
