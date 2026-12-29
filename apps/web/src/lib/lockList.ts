import { encodeMuxedAddress, parseMuxedAddress, type NewEntry } from "@purse/client";
import { StrKey } from "@stellar/stellar-sdk";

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
  return Buffer.from(JSON.stringify(rows), "utf8").toString("base64url");
}

export function listFromText(text: string | null | undefined): NewEntry[] | null {
  if (!text || text.length > 8_000) return null;
  try {
    const rows = JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 20) return null;
    return rows.map((row) => {
      const [label, cents, address] = row as [unknown, unknown, unknown];
      if (typeof label !== "string" || label === "" || typeof cents !== "string" || !/^[1-9]\d{0,14}$/.test(cents) || typeof address !== "string") throw new Error("row");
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

export const listInFragment = (fragment: string): NewEntry[] | null => listFromText(new URLSearchParams(fragment.replace(/^#/, "")).get("w"));
