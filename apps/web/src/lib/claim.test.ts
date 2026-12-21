import { describe, expect, it } from "vitest";
import { Keypair, StrKey, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  buildClaimArgs, claimMessageBytes, claimPubkeyHexForSecret, claimSecretMatchesPubkey, parseClaimSecretFromHash, signClaimMessage,
} from "./claim";

const DEST = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

describe("claim message (82 bytes)", () => {
  it("is prefix || u64 BE run || u32 BE index || 56-byte strkey", () => {
    const msg = claimMessageBytes(258n, 3, DEST);
    expect(msg.length).toBe(82);
    expect(new TextDecoder().decode(msg.slice(0, 14))).toBe("purse-claim-v1");
    expect([...msg.slice(14, 22)]).toEqual([0, 0, 0, 0, 0, 0, 1, 2]);
    expect([...msg.slice(22, 26)]).toEqual([0, 0, 0, 3]);
    expect(new TextDecoder().decode(msg.slice(26))).toBe(DEST);
  });

  it("handles the u64 and u32 maxima", () => {
    const msg = claimMessageBytes(0xffff_ffff_ffff_ffffn, 0xffff_ffff, DEST);
    expect([...msg.slice(14, 26)]).toEqual(Array(12).fill(255));
  });

  it("rejects out-of-range ids and bad destinations", () => {
    expect(() => claimMessageBytes(-1n, 0, DEST)).toThrow();
    expect(() => claimMessageBytes(1n << 64n, 0, DEST)).toThrow();
    expect(() => claimMessageBytes(1n, -1, DEST)).toThrow();
    expect(() => claimMessageBytes(1n, 0, "CSHORT")).toThrow();
  });
});

describe("claim signature", () => {
  const kp = Keypair.random();
  const secret = kp.secret();

  it("is a 64-byte ed25519 signature over the raw message", () => {
    const sig = signClaimMessage(secret, 7n, 2, DEST);
    expect(sig.length).toBe(64);
    expect(kp.verify(Buffer.from(claimMessageBytes(7n, 2, DEST)), Buffer.from(sig))).toBe(true);
  });

  it("does not verify for another destination, entry or run", () => {
    const sig = Buffer.from(signClaimMessage(secret, 7n, 2, DEST));
    const other = Keypair.random().publicKey();
    void other;
    expect(kp.verify(Buffer.from(claimMessageBytes(7n, 3, DEST)), sig)).toBe(false);
    expect(kp.verify(Buffer.from(claimMessageBytes(8n, 2, DEST)), sig)).toBe(false);
    expect(kp.verify(Buffer.from(claimMessageBytes(7n, 2, "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3")), sig)).toBe(false);
  });

  it("matches the pubkey stored on-chain (hex of the raw 32 bytes)", () => {
    const hex = claimPubkeyHexForSecret(secret);
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    expect(Buffer.from(hex, "hex").equals(StrKey.decodeEd25519PublicKey(kp.publicKey()))).toBe(true);
    expect(claimSecretMatchesPubkey(secret, hex)).toBe(true);
    expect(claimSecretMatchesPubkey(Keypair.random().secret(), hex)).toBe(false);
    expect(claimSecretMatchesPubkey(secret, "zz")).toBe(false);
  });

  it("builds typed ScVal arguments (u64, u32, address, bytes)", () => {
    const sig = signClaimMessage(secret, 7n, 2, DEST);
    const args = buildClaimArgs(7n, 2, DEST, sig);
    expect(args.map((a) => a.type)).toEqual(["scvU64", "scvU32", "scvAddress", "scvBytes"]);
    expect(args.every((a) => xdr.ScVal.is(a))).toBe(true);
    expect(args[0].type === "scvU64" && args[0].u64).toBe(7n);
    expect(args[1].type === "scvU32" && args[1].u32).toBe(2);
    expect(Buffer.from(scValToNative(args[3]) as Uint8Array).equals(Buffer.from(sig))).toBe(true);
    // Passing an ScVal through the spec's `Val` conversion (used by the kit's execute) leaves it untouched.
    expect(nativeToScVal(args[0])).toBe(args[0]);
    expect(() => buildClaimArgs(7n, 2, DEST, new Uint8Array(63))).toThrow();
  });
});

describe("claim link fragment", () => {
  it("reads the seed from the hash and rejects everything else", () => {
    const secret = Keypair.random().secret();
    expect(parseClaimSecretFromHash(`#${secret}`)).toEqual({ ok: true, secret });
    expect(parseClaimSecretFromHash("")).toEqual({ ok: false, reason: "missing" });
    expect(parseClaimSecretFromHash("#")).toEqual({ ok: false, reason: "missing" });
    expect(parseClaimSecretFromHash("#nope")).toEqual({ ok: false, reason: "invalid" });
  });
});
