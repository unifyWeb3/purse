import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { bn254 } from "@noble/curves/bn254";
import { areProven, ballotKeys, coverFor, forgedSheet, nameOf, newBallotSecret, packKeys, sealSheet, sheetLength, unpackKeys, type Seat } from "../src/ballot";
import { bytesToHex, hexToBytes } from "../src/encoding";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";

const Points = bn254.G1.ProjectivePoint;
const N = bn254.fields.Fr.ORDER;
const big = (b: Uint8Array) => BigInt(`0x${bytesToHex(b)}`);
const point = (b: Uint8Array) => (b.every((n) => n === 0) ? Points.ZERO : Points.fromAffine({ x: big(b.subarray(0, 32)), y: big(b.subarray(32, 64)) }));
const times = (p: InstanceType<typeof Points>, n: bigint) => (n % N === 0n || p.equals(Points.ZERO) ? Points.ZERO : p.multiply(((n % N) + N) % N));
const sha = (...parts: Uint8Array[]) => {
  const h = createHash("sha256");
  parts.forEach((p) => h.update(p));
  return new Uint8Array(h.digest());
};

const PASSKEYS = [1, 2, 3, 4].map((n) => `04${String(n).repeat(128)}`);
function room(judges: number, entries: number, top = 10) {
  const secrets = Array.from({ length: judges }, newBallotSecret);
  const keysHex = secrets.map((s, i) => ballotKeys(s, PASSKEYS[i], entries).keysHex);
  const seat = (judge: number): Seat => ({ lockId: 101n, judge, keysHex, entries, top });
  return { secrets, keysHex, seat };
}

/** The contract's own checks, written again one equation at a time. The contract itself is asked in scripts/jury-demo.mjs. */
function holds(s: Seat, sheet: Uint8Array, askTheHash = true): boolean {
  const each = sheetLength(1, s.top);
  const scBytes = (b: Uint8Array) => nativeToScVal(Buffer.from(b), { type: "bytes" });
  const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
  const keysHash = sha(xdr.ScVal.scvVec(s.keysHex.map((k) => scBytes(hexToBytes(k)))).toXdr() as Uint8Array);
  const context = nameOf("purse_sheet_v1", [nativeToScVal(s.lockId, { type: "u64" }), u32(s.judge), u32(s.entries), u32(s.top), scBytes(keysHash)]);
  for (let e = 0; e < s.entries; e++) {
    const part = sheet.subarray(e * each, (e + 1) * each);
    const numbers = 64 + (s.top + 1) * 128;
    const key = (k: number) => point(hexToBytes(s.keysHex[k]).subarray(e * 64, e * 64 + 64));
    const y = s.keysHex.reduce((sum, _, k) => (k < s.judge ? sum.add(key(k)) : k > s.judge ? sum.subtract(key(k)) : sum), Points.ZERO);
    const sealed = point(part.subarray(0, 64));
    let challenges = 0n;
    for (let k = 0; k <= s.top; k++) {
      const [a, b] = [0, 64].map((o) => point(part.subarray(64 + k * 128 + o, 128 + k * 128 + o)));
      const [c, r] = [0, 32].map((o) => big(part.subarray(numbers + k * 64 + o, numbers + k * 64 + o + 32)));
      challenges += c;
      if (!times(Points.BASE, r).equals(a.add(times(key(s.judge), c)))) return false;
      if (!times(y, r).equals(b.add(times(sealed.subtract(times(Points.BASE, BigInt(k))), c)))) return false;
    }
    const h = sha(context, Uint8Array.of(0, 0, 0, e), part.subarray(0, numbers));
    h[0] = 0;
    if (askTheHash && challenges % N !== big(h)) return false;
  }
  return true;
}
const seals = (sheet: Uint8Array, s: Seat) => Array.from({ length: s.entries }, (_, e) => point(sheet.subarray(e * sheetLength(1, s.top))));
const steps = (n: number) => times(Points.BASE, BigInt(n));

describe("a sealed sheet", () => {
  it("proves every score, and all sheets together give the totals", () => {
    const { secrets, seat } = room(3, 3);
    const scores = [[7, 0, 10], [9, 1, 8], [8, 10, 9]];
    const sheets = scores.map((s, j) => sealSheet(seat(j), secrets[j], s));
    sheets.forEach((s, j) => assert.ok(holds(seat(j), s), `judge ${j}`));
    const sums = [0, 1, 2].map((e) => sheets.map((s) => seals(s, seat(0))[e]).reduce((a, b) => a.add(b)));
    assert.deepEqual(sums.map((p) => [24, 11, 27].map(steps).findIndex((q) => q.equals(p))), [0, 1, 2]);
  });

  it("belongs to one judge, one lock and one set of keys", () => {
    const { secrets, seat } = room(3, 1);
    const sheet = sealSheet(seat(0), secrets[0], [4]);
    assert.ok(!holds({ ...seat(0), lockId: 102n }, sheet));
    assert.ok(!holds(seat(1), sheet));
    assert.ok(!holds({ ...seat(0), top: 9 }, sheet.subarray(0, sheetLength(1, 9))));
    assert.throws(() => sealSheet(seat(1), secrets[0], [4]), /doesn't hold the secret/);
  });

  it("takes whole scores from 0 to the highest, one for every entry", () => {
    const { secrets, seat } = room(3, 2);
    for (const bad of [[11, 0], [-1, 0], [1.5, 0], [NaN, 0], [3], [1, 2, 3]]) assert.throws(() => sealSheet(seat(0), secrets[0], bad), /whole score from 0 to 10/);
  });

  it("can't be forged for eleven out of ten: every equation holds, and the hash doesn't", () => {
    const { secrets, seat } = room(3, 1);
    const sheet = forgedSheet(seat(0), secrets[0], [11]);
    assert.equal(sheet.length, sheetLength(1, 10));
    assert.ok(!holds(seat(0), sheet));
    assert.ok(holds(seat(0), sheet, false), "a worse forgery than it could be");
  });

  // In the first version the made-up challenges were smaller than the real one, so anybody could read every score.
  it("doesn't show which of the eleven answers is the real one", () => {
    const { secrets, seat } = room(3, 1);
    const place = Array<number>(11).fill(0);
    let large = 0;
    const rounds = 330;
    for (let i = 0; i < rounds; i++) {
      const score = i % 11;
      const sheet = sealSheet(seat(0), secrets[0], [score]);
      const c = Array.from({ length: 11 }, (_, k) => big(sheet.subarray(64 + 11 * 128 + k * 64, 96 + 11 * 128 + k * 64)));
      place[c.filter((n) => n < c[score]).length]++;
      large += c.filter((n) => n > N / 2n).length;
    }
    // Its rank among the eleven is as good as random: about 30 each. A chance of one in a million is 60 for ten degrees of freedom.
    const chi = place.reduce((sum, n) => sum + (n - rounds / 11) ** 2 / (rounds / 11), 0);
    assert.ok(chi < 50, `ranks ${place.join(" ")}`);
    assert.ok(Math.abs(large / (rounds * 11) - 0.5) < 0.05, "challenges fill the whole range");
  });

  it("is refused when the other judges' keys cancel each other", () => {
    const { secrets, keysHex, seat } = room(3, 1);
    // Judge 2 repeats judge 0's keys, so judge 1's mask is nothing.
    assert.throws(() => sealSheet({ ...seat(1), keysHex: [keysHex[0], keysHex[1], keysHex[0]] }, secrets[1], [5]), /cancel each other/);
  });
});

describe("a judge's keys", () => {
  it("come with a proof that fits this passkey and these keys only", () => {
    const secret = newBallotSecret();
    const b = ballotKeys(secret, PASSKEYS[0], 8);
    assert.equal(b.keysHex.length, 8 * 128);
    assert.ok(areProven(b, PASSKEYS[0]));
    assert.ok(!areProven(b, PASSKEYS[1]));
    assert.ok(!areProven({ ...b, keysHex: ballotKeys(newBallotSecret(), PASSKEYS[0], 8).keysHex }, PASSKEYS[0]));
    assert.ok(!areProven({ ...b, keysHex: b.keysHex.slice(128) }, PASSKEYS[0]));
    assert.ok(!areProven({ keysHex: "", proofHex: b.proofHex }, PASSKEYS[0]));
    assert.ok(!areProven({ keysHex: "ab".repeat(64), proofHex: b.proofHex }, PASSKEYS[0]), "not on the curve");
  });
  it("are the same for the same secret, whatever the number of entries", () => {
    const secret = newBallotSecret();
    assert.ok(ballotKeys(secret, PASSKEYS[0], 8).keysHex.startsWith(ballotKeys(secret, PASSKEYS[0], 3).keysHex));
  });
});

describe("keys in a judge's code", () => {
  it("come out as they went in, and nothing else is taken for a key", () => {
    const { keysHex } = ballotKeys(newBallotSecret(), PASSKEYS[0], 8);
    const packed = packKeys(keysHex);
    assert.equal(packed.length, 8 * 33);
    assert.equal(unpackKeys(packed), keysHex);
    const wrong = (at: number, to: number) => { const b = Uint8Array.from(packed); b[at] = to; return b; };
    assert.throws(() => unpackKeys(packed.subarray(1)));
    assert.throws(() => unpackKeys(wrong(0, 4)));
    assert.throws(() => unpackKeys(wrong(1, 255)), "x is larger than the field");
    assert.throws(() => unpackKeys(new Uint8Array(0)));
  });
});

describe("covering for a judge who stayed away", () => {
  it("leaves the total of the others", () => {
    const { secrets, seat } = room(4, 2);
    const here = [0, 1, 3];
    const scores: Record<number, number[]> = { 0: [1, 9], 1: [2, 8], 3: [3, 7] };
    const sealed = here.map((j) => seals(sealSheet(seat(j), secrets[j], scores[j]), seat(j)));
    const shared = here.map((j) => coverFor(seat(j), secrets[j], [2])).map((c) => [0, 1].map((e) => point(c.subarray(e * 224))));
    [6, 24].forEach((total, e) => {
      const all = sealed.map((s) => s[e]).reduce((a, b) => a.add(b));
      const masks = shared.map((s) => s[e]).reduce((a, b) => a.add(b));
      assert.ok(all.subtract(masks).equals(steps(total)));
    });
  });
});
