import { Address, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { buildClaimMessage, bytesToHex } from "@purse/client/encoding";

export const CLAIM_MESSAGE_BYTE_LENGTH = 82;
export const CLAIM_SIGNATURE_BYTE_LENGTH = 64;

export type ClaimSecretResult =
  | { ok: true; secret: string }
  | { ok: false; reason: "missing" | "invalid" };

/**
 * Read the one-time claim secret from the URL fragment. Fragments are never
 * sent to the server, logged, or persisted. The returned object is held in
 * memory only.
 */
export function parseClaimSecretFromHash(hash: string): ClaimSecretResult {
  if (typeof hash !== "string" || hash.length === 0) return { ok: false, reason: "missing" };
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (raw.length === 0) return { ok: false, reason: "missing" };
  if (!StrKey.isValidEd25519SecretSeed(raw)) return { ok: false, reason: "invalid" };
  return { ok: true, secret: raw };
}

/** Hex of the raw 32-byte ed25519 public key behind a claim secret. */
export function claimPubkeyHexForSecret(secret: string): string {
  const keypair = Keypair.fromSecret(secret);
  return bytesToHex(StrKey.decodeEd25519PublicKey(keypair.publicKey()));
}

/** True when the secret in the link is the one-time key for this prize. */
export function claimSecretMatchesPubkey(secret: string, pubkeyHex: string): boolean {
  try {
    const expected = pubkeyHex.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(expected)) return false;
    return claimPubkeyHexForSecret(secret) === expected;
  } catch {
    return false;
  }
}

/** Raw 82-byte message: "purse-claim-v1" || run id || entry index || destination. */
export function claimMessageBytes(runId: bigint, entryIndex: number, destination: string): Uint8Array {
  return buildClaimMessage(runId, entryIndex, destination);
}

/**
 * Sign the raw 82-byte claim message with the one-time ed25519 key. No hash or
 * pre-hash step — Stellar's ed25519 implementation signs the message bytes.
 */
export function signClaimMessage(
  secret: string,
  runId: bigint,
  entryIndex: number,
  destination: string,
): Uint8Array {
  if (claimMessageBytes(runId, entryIndex, destination).length !== CLAIM_MESSAGE_BYTE_LENGTH) {
    throw new Error("Claim message must be 82 bytes");
  }
  const keypair = Keypair.fromSecret(secret);
  const signature = keypair.sign(Buffer.from(claimMessageBytes(runId, entryIndex, destination)));
  if (signature.length !== CLAIM_SIGNATURE_BYTE_LENGTH) {
    throw new Error("Claim signature must be 64 bytes");
  }
  return Uint8Array.from(signature);
}

/** Contract arguments for the claim call, as ScVals accepted by Smart Account Kit. */
export function buildClaimArgs(
  runId: bigint,
  entryIndex: number,
  destination: string,
  signature: Uint8Array,
): xdr.ScVal[] {
  if (signature.length !== CLAIM_SIGNATURE_BYTE_LENGTH) {
    throw new Error("Claim signature must be 64 bytes");
  }
  const destinationAddress = new Address(destination);
  return [
    nativeToScVal(runId, { type: "u64" }),
    nativeToScVal(entryIndex, { type: "u32" }),
    destinationAddress.toScVal(),
    nativeToScVal(Buffer.from(signature), { type: "bytes" }),
  ];
}
