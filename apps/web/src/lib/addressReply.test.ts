import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import type { Destination, Run } from "@purse/client";
import { buildClaimMessage, encodeMuxedAddress } from "@purse/client/encoding";
import { addressMessage, buildReplyLink, judgeReply, parseReply } from "./addressReply";
import { claimPubkeyHexForSecret, signClaimMessage } from "./claim";

const secret = Keypair.random().secret();
const wallet = Keypair.random().publicKey();
const claim: Destination = { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) };
type Status = Run["entries"][number]["status"];
const run = (over: { id?: bigint; destination?: Destination; status?: Status } = {}): Run =>
  ({ id: over.id ?? 1500n, entries: [0, 1].map((index) => ({ index, status: over.status ?? "pending", destination: over.destination ?? claim })) }) as unknown as Run;
const fragment = (link: string) => link.slice(link.indexOf("#"));
const reply = (address = wallet, id = 1500n, entry = 0, key = secret) => parseReply(fragment(buildReplyLink(id, entry, address, key)))!;

describe("a winner's reply with an address", () => {
  it("is accepted for the prize it was signed for", () => {
    expect(judgeReply(run(), 0, reply())).toBe("ok");
    expect(judgeReply(run(), 0, reply(encodeMuxedAddress(wallet, 7n)))).toBe("ok");
  });

  it("never carries the claim link's key", () => {
    const link = buildReplyLink(1500n, 0, wallet, secret);
    expect(link).toMatch(/^\/reply\/1500\/0#G[A-Z2-7]{55}\.[0-9a-f]{128}$/);
    expect(link).not.toContain(secret);
  });

  it("is refused once the address or the signature was altered", () => {
    const good = fragment(buildReplyLink(1500n, 0, wallet, secret));
    const thief = Keypair.random().publicKey();
    expect(judgeReply(run(), 0, parseReply(good.replace(wallet, thief))!)).toBe("not-signed");
    expect(judgeReply(run(), 0, parseReply(good.slice(0, -1) + (good.endsWith("0") ? "1" : "0"))!)).toBe("not-signed");
    // The same account behind another ID is another destination.
    const muxed = fragment(buildReplyLink(1500n, 0, encodeMuxedAddress(wallet, 7n), secret));
    expect(judgeReply(run(), 0, parseReply(muxed.replace(encodeMuxedAddress(wallet, 7n), encodeMuxedAddress(wallet, 8n)))!)).toBe("not-signed");
  });

  it("is refused for another run, another prize, or another link", () => {
    expect(judgeReply(run({ id: 1501n }), 0, reply())).toBe("not-signed");
    expect(judgeReply(run(), 1, reply())).toBe("not-signed");
    expect(judgeReply(run(), 0, reply(wallet, 1500n, 0, Keypair.random().secret()))).toBe("not-signed");
    expect(judgeReply(run(), 5, reply())).toBe("no-prize");
  });

  it("is bound to the contract that keeps the run", () => {
    // Runs below 1001 live on the first contract.
    const text = (id: bigint) => Buffer.from(addressMessage(id, 0, wallet)).toString("latin1");
    expect(text(41n).slice(16, 72)).not.toBe(text(1500n).slice(16, 72));
  });

  it("comes too late for a prize that was paid, held, claimed or taken back", () => {
    for (const status of ["paid", "held", "claimed", "reclaimed"] as const) expect(judgeReply(run({ status }), 0, reply())).toBe("too-late");
  });

  it("can't change a prize that has an address already", () => {
    expect(judgeReply(run({ destination: { kind: "wallet", address: Keypair.random().publicKey() } }), 0, reply())).toBe("has-address");
    expect(judgeReply(run({ destination: { kind: "wallet", address: wallet } }), 0, reply())).toBe("done");
    expect(judgeReply(run({ destination: { kind: "muxed", address: wallet, id: 7n } }), 0, reply())).toBe("has-address");
  });

  it("can't be used as a claim, nor a claim as a reply", () => {
    const claimed = signClaimMessage(secret, 1500n, 0, wallet);
    expect(judgeReply(run(), 0, { ...reply(), signature: claimed })).toBe("not-signed");
    const key = Keypair.fromSecret(secret);
    expect(key.verify(Buffer.from(buildClaimMessage(1500n, 0, wallet)), Buffer.from(reply().signature))).toBe(false);
  });

  it("is refused when it can't be read", () => {
    for (const bad of ["", "#", `#${wallet}`, `#${wallet}.xyz`, `#hello.${"0".repeat(128)}`, `#${wallet}.${"0".repeat(128)}.x`, `#${secret}.${"0".repeat(128)}`]) expect(parseReply(bad), bad).toBeNull();
  });
});
