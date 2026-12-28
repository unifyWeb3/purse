import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { contractForRun, type Destination, type Run } from "@purse/client";
import { hexToBytes } from "@purse/client/encoding";
import { muxedString, parseAddressInput } from "./address";
import { absoluteAppUrl } from "./claimLinks";

/**
 * A winner with a claim link can ask to be paid straight to a wallet instead, as long as the prize
 * hasn't been paid. They sign the address with the link's one-time key and send the organizer a reply
 * link. The organizer's own `set_destination` then makes the change, so the reply itself moves nothing.
 *
 * The prefix differs from the claim message's ("purse-claim-v1"), so neither signature can ever be used
 * as the other. The contract, run and prize are in the message, so a reply is good for one prize only.
 */
export const ADDRESS_MESSAGE_PREFIX = "purse-address-v1";

export function addressMessage(runId: bigint, entryIndex: number, address: string): Uint8Array {
  if (!Number.isInteger(entryIndex) || entryIndex < 0 || entryIndex > 0xffff_ffff) throw new RangeError("entry index out of range");
  const text = new TextEncoder();
  const head = text.encode(ADDRESS_MESSAGE_PREFIX + contractForRun(runId).contractId);
  const tail = text.encode(address);
  const message = new Uint8Array(head.length + 12 + tail.length);
  const view = new DataView(message.buffer);
  message.set(head);
  view.setBigUint64(head.length, runId);
  view.setUint32(head.length + 8, entryIndex);
  message.set(tail, head.length + 12);
  return message;
}

export interface AddressReply {
  /** As the winner typed it: G… or M…. */
  address: string;
  destination: Extract<Destination, { kind: "wallet" | "muxed" }>;
  signature: Uint8Array;
}

/** The link the winner sends back. It holds the address and a signature, never the claim link's key. */
export function buildReplyLink(runId: bigint, entryIndex: number, address: string, claimSecret: string): string {
  const signature = Keypair.fromSecret(claimSecret).sign(Buffer.from(addressMessage(runId, entryIndex, address)));
  return absoluteAppUrl(`/reply/${runId}/${entryIndex}#${address}.${Buffer.from(signature).toString("hex")}`);
}

export function parseReply(fragment: string): AddressReply | null {
  const [address, hex, ...rest] = fragment.replace(/^#/, "").split(".");
  if (rest.length > 0 || !/^[0-9a-f]{128}$/.test(hex ?? "")) return null;
  const parsed = parseAddressInput(address);
  return parsed.ok ? { address, destination: parsed.destination, signature: hexToBytes(hex) } : null;
}

export type ReplyVerdict =
  | "ok"
  /** The run has no such prize. */
  | "no-prize"
  /** Paid, held for the claim link, claimed or taken back: the destination can't change any more. */
  | "too-late"
  /** The prize already goes to this very address. */
  | "done"
  /** The prize goes to another address now, so no claim link speaks for it. */
  | "has-address"
  /** Not signed by this prize's link: altered, meant for another prize, or signed with a link since replaced. */
  | "not-signed";

const sameAddress = (a: Destination, b: AddressReply["destination"]) => (a.kind === "wallet" ? b.kind === "wallet" && a.address === b.address : a.kind === "muxed" && b.kind === "muxed" && a.address === b.address && a.id === b.id);

/** Is this reply from the winner of this prize, and can it still be used? Asks the run as it is on-chain now. */
export function judgeReply(run: Run, entryIndex: number, reply: AddressReply): ReplyVerdict {
  const entry = run.entries[entryIndex];
  if (!entry) return "no-prize";
  if (sameAddress(entry.destination, reply.destination)) return entry.status === "pending" ? "done" : "too-late";
  if (entry.status !== "pending") return "too-late";
  if (entry.destination.kind !== "claim") return "has-address";
  return signedByClaimKey(run.id, entryIndex, reply, entry.destination.pubkeyHex) ? "ok" : "not-signed";
}

export function signedByClaimKey(runId: bigint, entryIndex: number, reply: Pick<AddressReply, "address" | "signature">, claimPubkeyHex: string): boolean {
  try {
    const key = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(hexToBytes(claimPubkeyHex, 32))));
    return key.verify(Buffer.from(addressMessage(runId, entryIndex, reply.address)), Buffer.from(reply.signature));
  } catch {
    return false;
  }
}

/** A destination the way people know it. */
export const addressText = (d: AddressReply["destination"]): string => (d.kind === "muxed" ? (muxedString(d) ?? d.address) : d.address);
