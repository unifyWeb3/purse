import { StrKey } from "@stellar/stellar-sdk";
import { encodeMuxedAddress, parseMuxedAddress } from "@purse/client/encoding";
import type { Destination, Entry } from "@purse/client";

export type ParsedAddress =
  | { ok: true; destination: Extract<Destination, { kind: "wallet" | "muxed" }> }
  | { ok: false; error: string };

export const ADDRESS_INPUT_ERROR =
  "Enter a Stellar address (starts with G or M), or choose 'no wallet yet'";

export function isValidWalletAddress(value: string): boolean {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value.trim());
}

export function isValidMuxedAddress(value: string): boolean {
  return typeof value === "string" && StrKey.isValidMed25519PublicKey(value.trim());
}

/**
 * Parse a G… wallet or M… muxed address typed by an organizer. An M address
 * becomes `{ kind: "muxed", address: underlyingG, id }` because the contract
 * pays the underlying account and stores the muxed id for display only.
 */
export function parseAddressInput(input: string): ParsedAddress {
  const value = (input ?? "").trim();
  if (value === "") return { ok: false, error: ADDRESS_INPUT_ERROR };
  if (isValidWalletAddress(value)) {
    return { ok: true, destination: { kind: "wallet", address: value } };
  }
  if (isValidMuxedAddress(value)) {
    try {
      const { base, id } = parseMuxedAddress(value);
      return { ok: true, destination: { kind: "muxed", address: base, id } };
    } catch {
      return { ok: false, error: ADDRESS_INPUT_ERROR };
    }
  }
  return { ok: false, error: ADDRESS_INPUT_ERROR };
}

/** Underlying G… account a wallet or muxed destination pays, else null. */
export function underlyingAccount(destination: Destination): string | null {
  switch (destination.kind) {
    case "wallet":
    case "muxed":
      return destination.address;
    default:
      return null;
  }
}

/** Rebuild the M… string for a stored muxed destination, or null if invalid. */
export function muxedString(destination: Extract<Destination, { kind: "muxed" }>): string | null {
  try {
    return encodeMuxedAddress(destination.address, destination.id);
  } catch {
    return null;
  }
}

/** Plain-language destination kind for tables. */
export function destinationKindLabel(destination: Destination): string {
  switch (destination.kind) {
    case "wallet":
      return "Wallet";
    case "muxed":
      return "Muxed address";
    case "claim":
      return "Claim link";
  }
}

/** Short one-line destination description (without the label text). */
export function destinationSummary(destination: Destination): string {
  switch (destination.kind) {
    case "wallet":
      return destination.address;
    case "muxed": {
      const muxed = muxedString(destination);
      return muxed ? `${muxed} → ${destination.address}` : destination.address;
    }
    case "claim":
      return "No wallet yet — claim link";
  }
}

export function entryDestinationKind(entry: Pick<Entry, "destination">): "wallet" | "muxed" | "claim" {
  return entry.destination.kind;
}
