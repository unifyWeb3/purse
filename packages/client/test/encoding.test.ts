import assert from "node:assert/strict";
import test from "node:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  buildClaimMessage,
  bytesToHex,
  encodeMuxedAddress,
  hexToBytes,
  parseMuxedAddress,
  stroopsForUsdCents,
} from "../src/encoding";

test("claim message is exactly the 82-byte layout the contract rebuilds", () => {
  const runId = 0x0102030405060708n;
  const entryIndex = 0x0a0b0c0d;
  const destination = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
  const msg = buildClaimMessage(runId, entryIndex, destination);
  assert.equal(msg.length, 82);
  assert.equal(Buffer.from(msg.subarray(0, 14)).toString("ascii"), "purse-claim-v1");
  assert.deepEqual(Array.from(msg.subarray(14, 22)), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(Array.from(msg.subarray(22, 26)), [10, 11, 12, 13]);
  assert.equal(Buffer.from(msg.subarray(26)).toString("ascii"), destination);
  assert.equal(destination.length, 56);

  const signature = Keypair.random().sign(Buffer.from(msg));
  assert.equal(signature.length, 64);
});

test("claim message rejects invalid inputs", () => {
  assert.throws(() => buildClaimMessage(1n, 0, "too-short"));
  assert.throws(() => buildClaimMessage(-1n, 0, "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F"));
  assert.throws(() => buildClaimMessage(1n, -1, "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F"));
});

test("muxed address round-trips base + 64-bit id", () => {
  const base = "GC4RGY6VW3IZ7MXVXWEZU5VD23LKNRFSNCYHL4KARBKKVCZ2FOC3Y7XJ";
  const muxed = encodeMuxedAddress(base, 1n);
  assert.ok(muxed.startsWith("M"));
  assert.ok(StrKey.isValidMed25519PublicKey(muxed));
  assert.deepEqual(parseMuxedAddress(muxed), { base, id: 1n });

  const bigId = 0xffff_ffff_ffff_ffffn;
  assert.deepEqual(parseMuxedAddress(encodeMuxedAddress(base, bigId)), { base, id: bigId });
  assert.throws(() => parseMuxedAddress(base));
  assert.throws(() => encodeMuxedAddress(base, -1n));
});

test("hex helpers round-trip and validate", () => {
  const bytes = new Uint8Array(Array.from({ length: 32 }, (_, i) => i));
  const hex = bytesToHex(bytes);
  assert.equal(hex.length, 64);
  assert.deepEqual(hexToBytes(hex, 32), bytes);
  assert.throws(() => hexToBytes("xyz"));
  assert.throws(() => hexToBytes(hex, 31));
});

test("stroops conversion floors like the contract", () => {
  // $1.00 at 0.25 USD/XLM (14 dp = 25_000_000_000_000) = 4 XLM = 40_000_000 stroops.
  assert.equal(stroopsForUsdCents(100n, 25_000_000_000_000n), 40_000_000n);
  // floor: $0.01 at ~$0.3333... USD/XLM -> floor(1e17 / 33333333333333) = 300000 stroops
  assert.equal(stroopsForUsdCents(1n, 33_333_333_333_333n), 300_000n);
  // $50.00 at median 14-dp price, result >= 1
  const s = stroopsForUsdCents(5000n, 1_500_000_000_000_000n);
  assert.equal(s, (5000n * 10n ** 19n) / 1_500_000_000_000_000n);
  assert.ok(s > 0n);
  assert.throws(() => stroopsForUsdCents(1n, 0n));
});
