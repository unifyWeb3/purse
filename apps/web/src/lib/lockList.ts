import { encodeMuxedAddress, parseMuxedAddress, type NewEntry } from "@purse/client";
import { StrKey } from "@stellar/stellar-sdk";
import { fromBase64Url, toBase64Url } from "./base64url";

/**
 * The winners a lock should pay, in a link. The contract knows a list only by its hash until it pays
 * it, so the list travels between judges in the part after #, which no server sees. Nobody has to
 * trust the link: another list has another hash, and the signatures don't count for it.
 */
export function listToText(winners: NewEntry[]): string {
  const rows = winners.map((w) => {
    if (w.destination.kind === "claim") throw new Error("a locked list pays addresses only");
    return [w.label, w.usdCents.toString(), w.destination.kind === "muxed" ? encodeMuxedAddress(w.destination.address, w.destination.id) : w.destination.address];
  });
  return toBase64Url(new TextEncoder().encode(JSON.stringify(rows)));
}

/** Text that hides or reorders what a judge reads: control characters, invisible marks, right-to-left switches. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const MAX_LABEL = 60;

export function listFromText(text: string | null | undefined): NewEntry[] | null {
  if (!text || text.length > 8_000) return null;
  try {
    const rows = JSON.parse(new TextDecoder().decode(fromBase64Url(text))) as unknown;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 20) return null;
    return rows.map((row) => {
      const [label, cents, address] = row as [unknown, unknown, unknown];
      if (typeof label !== "string" || label.trim() === "" || label.length > MAX_LABEL || HIDDEN.test(label) || typeof cents !== "string" || !/^[1-9]\d{0,14}$/.test(cents) || typeof address !== "string") throw new Error("row");
      if (StrKey.isValidEd25519PublicKey(address)) return { label, usdCents: BigInt(cents), destination: { kind: "wallet" as const, address } };
      const { base, id } = parseMuxedAddress(address);
      return { label, usdCents: BigInt(cents), destination: { kind: "muxed" as const, address: base, id } };
    });
  } catch {
    return null;
  }
}

export const listTotal = (winners: NewEntry[]): bigint => winners.reduce((sum, w) => sum + w.usdCents, 0n);

export const lockPath = (id: bigint | string, winners?: NewEntry[] | null): string => `/lock/${id}${winners ? `#w=${listToText(winners)}` : ""}`;

/** What a person pastes to their AI agent so that it presses Pay. `link` is the lock's whole link, winners included. */
export const agentRequest = (endpoint: string, link: string): string =>
  `Pay the winners of this prize lock on Stellar testnet. Use the MCP server at ${endpoint} and call its tool pay_lock with this link, whole and unchanged:\n${link}\nIf it refuses, tell me why. Don't edit the link.`;

export const listInFragment = (fragment: string): NewEntry[] | null => listFromText(new URLSearchParams(fragment.replace(/^#/, "")).get("w"));
