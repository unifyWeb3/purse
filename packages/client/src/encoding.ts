import { StrKey } from "@stellar/stellar-sdk";

/** Purse claim-signature message header (14 ASCII bytes), per contract-api §2. */
export const CLAIM_MESSAGE_PREFIX = "purse-claim-v1";

/** Fixed-size (82-byte) claim message: prefix || run_id(u64 BE) || entry_index(u32 BE) || destination strkey (56 ASCII bytes). */
export function buildClaimMessage(runId: bigint, entryIndex: number, destination: string): Uint8Array {
  if (runId < 0n || runId > 0xffff_ffff_ffff_ffffn) {
    throw new RangeError(`runId out of u64 range: ${runId}`);
  }
  if (!Number.isInteger(entryIndex) || entryIndex < 0 || entryIndex > 0xffff_ffff) {
    throw new RangeError(`entryIndex out of u32 range: ${entryIndex}`);
  }
  const prefix = new TextEncoder().encode(CLAIM_MESSAGE_PREFIX);
  if (prefix.length !== 14) throw new Error("internal: claim prefix must be 14 bytes");
  const destBytes = new TextEncoder().encode(destination);
  if (destBytes.length !== 56) {
    throw new Error(`claim destination must be a 56-character ASCII address (got ${destBytes.length} bytes)`);
  }
  const msg = new Uint8Array(prefix.length + 8 + 4 + destBytes.length);
  msg.set(prefix, 0);
  const view = new DataView(msg.buffer);
  view.setBigUint64(prefix.length, runId, false);
  view.setUint32(prefix.length + 8, entryIndex, false);
  msg.set(destBytes, prefix.length + 8 + 4);
  if (msg.length !== 82) throw new Error("internal: claim message must be 82 bytes");
  return msg;
}

/** Parse a muxed `M…` address into its underlying `G…` account and 64-bit id. */
export function parseMuxedAddress(muxed: string): { base: string; id: bigint } {
  if (!StrKey.isValidMed25519PublicKey(muxed)) {
    throw new Error("Invalid muxed address (expected M… strkey)");
  }
  const raw = Buffer.from(StrKey.decodeMed25519PublicKey(muxed));
  if (raw.length !== 40) throw new Error("Invalid muxed address payload");
  const base = StrKey.encodeEd25519PublicKey(raw.subarray(0, 32));
  const id = raw.readBigUInt64BE(32);
  return { base, id };
}

/** Encode an underlying `G…` account + 64-bit id as a muxed `M…` address. */
export function encodeMuxedAddress(base: string, id: bigint): string {
  if (!StrKey.isValidEd25519PublicKey(base)) {
    throw new Error("Invalid base account (expected G… strkey)");
  }
  if (id < 0n || id > 0xffff_ffff_ffff_ffffn) {
    throw new RangeError(`muxed id out of u64 range: ${id}`);
  }
  const baseRaw = Buffer.from(StrKey.decodeEd25519PublicKey(base));
  const idRaw = Buffer.alloc(8);
  idRaw.writeBigUInt64BE(id, 0);
  return StrKey.encodeMed25519PublicKey(Buffer.concat([baseRaw, idRaw]));
}

/**
 * XLM stroops for a USD-cent amount at the receipt's 14-dp USD/XLM median:
 * floor(usdCents * 10^19 / medianPrice), exactly as the contract computes it.
 */
export function stroopsForUsdCents(usdCents: bigint, medianPrice: bigint): bigint {
  if (usdCents < 0n) throw new RangeError("usdCents must be non-negative");
  if (medianPrice <= 0n) throw new RangeError("medianPrice must be positive");
  return (usdCents * 10n ** 19n) / medianPrice;
}

/** Hex helpers (lowercase, no 0x prefix). */
export function bytesToHex(input: Uint8Array | ArrayLike<number>): string {
  return Buffer.from(input as Uint8Array).toString("hex");
}

export function hexToBytes(hex: string, expectedLength?: number): Uint8Array {
  const clean = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error("Invalid hex string");
  }
  const out = Uint8Array.from(Buffer.from(clean, "hex"));
  if (expectedLength !== undefined && out.length !== expectedLength) {
    throw new Error(`Expected ${expectedLength} bytes, got ${out.length}`);
  }
  return out;
}
