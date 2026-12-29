import { bn254 } from "@noble/curves/bn254";
import { Buffer } from "buffer";
import { Address, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deploymentJson from "../../../deployments/testnet.json";
import { bytesToHex, hexToBytes } from "./encoding";

/**
 * The judges' side of contracts/clasp/src/ballot.rs: seal a score so that nobody can read it, and
 * prove that it is a fair one. All of it runs in the judge's browser. Not audited.
 *
 * Judge j has a secret x for every entry and publishes X = x·G. A score s is sealed as C = x·Y + s·G,
 * where Y is the sum of the keys of the judges before j minus those after j. Added up over all
 * judges the masks cancel, and only the entry's total is left.
 */

type Point = InstanceType<typeof bn254.G1.ProjectivePoint>;
const Points = bn254.G1.ProjectivePoint;
const G = Points.BASE;
const N = bn254.fields.Fr.ORDER;
/** Bytes of a point (x, then y) and of a number. The point at infinity is all zeros. */
const POINT = 64;
const NUMBER = 32;

const mod = (n: bigint): bigint => ((n % N) + N) % N;
const times = (p: Point, n: bigint): Point => (n === 0n || p.equals(Points.ZERO) ? Points.ZERO : p.multiply(n));
const sha256 = (b: Uint8Array): Uint8Array => Uint8Array.from(hash(Buffer.from(b) as never));
const toNumber = (b: Uint8Array): bigint => BigInt(`0x${bytesToHex(b)}`);
const numberBytes = (n: bigint): Uint8Array => hexToBytes(n.toString(16).padStart(2 * NUMBER, "0"));
const u32 = (n: number): Uint8Array => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Many points at once: bringing them into the form the contract reads costs one division for all. */
function pointBytes(points: Point[]): Uint8Array[] {
  return Points.normalizeZ(points).map((p) => {
    if (p.equals(Points.ZERO)) return new Uint8Array(POINT);
    const { x, y } = p.toAffine();
    return join([numberBytes(x), numberBytes(y)]);
  });
}

function readPoint(b: Uint8Array): Point {
  if (b.length !== POINT) throw new Error("not a point");
  const p = Points.fromAffine({ x: toNumber(b.subarray(0, 32)), y: toNumber(b.subarray(32)) });
  p.assertValidity();
  return p;
}
const pointsOf = (hex: string): Point[] => {
  const b = hexToBytes(hex);
  return Array.from({ length: b.length / POINT }, (_, i) => readPoint(b.subarray(i * POINT, (i + 1) * POINT)));
};

/** Any number below the order of the curve, all equally likely. A number a reader can tell apart from the others would show which score is the real one. */
function anyNumber(): bigint {
  return toNumber(crypto.getRandomValues(new Uint8Array(48))) % N;
}
/** 248 bits of a hash, as the contract takes them. */
function challenge(h: Uint8Array): bigint {
  const b = Uint8Array.from(h);
  b[0] = 0;
  return toNumber(b);
}

const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(b) as never);
const number = (n: number) => nativeToScVal(n, { type: "u32" });
const vec = (v: xdr.ScVal[]) => xdr.ScVal.scvVec(v);
const digest = (v: xdr.ScVal): Uint8Array => sha256(v.toXdr() as Uint8Array);

/** `name_of` in the contract: a hash that belongs to this network and this contract. */
export function nameOf(what: string, thing: xdr.ScVal[], contractId: string = deploymentJson.clasp.contractId): Uint8Array {
  const network = sha256(new TextEncoder().encode(deploymentJson.networkPassphrase));
  return digest(vec([xdr.ScVal.scvSymbol(what), bytes(network), new Address(contractId).toScVal(), vec(thing)]));
}

// ---------------------------------------------------------------------------
// A judge's keys
// ---------------------------------------------------------------------------

export interface BallotKeys {
  /** One point for each entry the judge could score, 128 hex characters each. */
  keysHex: string;
  proofHex: string;
}

/** The secret a judge keeps on their device. It seals one sheet and is worth nothing afterwards. */
export const newBallotSecret = (): string => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));

function secretNumbers(secretHex: string, count: number): bigint[] {
  const seed = hexToBytes(secretHex, 32);
  // Two hashes for each, so that the remainder is as good as evenly spread.
  return Array.from({ length: count }, (_, e) => mod(toNumber(join([0, 1].map((part) => sha256(join([seed, u32(e), u32(part)])))))));
}

const keyChallenge = (passkeyHex: string, keys: Uint8Array, r: Uint8Array, contractId?: string) =>
  challenge(nameOf("purse_ballot_keys_v1", [bytes(hexToBytes(passkeyHex)), bytes(keys), bytes(r)], contractId));

/** Public keys for a secret, with the proof that somebody knows it. They only work with this passkey. */
export function ballotKeys(secretHex: string, passkeyHex: string, count: number, contractId?: string): BallotKeys {
  const x = secretNumbers(secretHex, count);
  const keys = join(pointBytes(x.map((n) => times(G, n))));
  const w = anyNumber();
  const [r] = pointBytes([times(G, w)]);
  const t = keyChallenge(passkeyHex, keys, r, contractId);
  let power = 1n;
  let z = w;
  for (const n of x) {
    power = mod(power * t);
    z = mod(z + power * n);
  }
  return { keysHex: bytesToHex(keys), proofHex: bytesToHex(join([r, numberBytes(z)])) };
}

/** Does somebody know the secret behind every one of these keys? The contract asks the same when the money is locked. */
export function areProven(b: BallotKeys, passkeyHex: string, contractId?: string): boolean {
  try {
    const keys = hexToBytes(b.keysHex);
    const proof = hexToBytes(b.proofHex, POINT + NUMBER);
    if (keys.length === 0 || keys.length % POINT !== 0) return false;
    const t = keyChallenge(passkeyHex, keys, proof.subarray(0, POINT), contractId);
    let power = 1n;
    let right = readPoint(proof.subarray(0, POINT));
    for (const key of pointsOf(b.keysHex)) {
      power = mod(power * t);
      right = right.add(times(key, power));
    }
    return times(G, mod(toNumber(proof.subarray(POINT)))).equals(right);
  } catch {
    return false;
  }
}

/** Keys as they travel in a judge's code: 33 bytes each instead of 64. The other half can be worked out. */
export const packKeys = (keysHex: string): Uint8Array =>
  join(Points.normalizeZ(pointsOf(keysHex)).map((p) => join([Uint8Array.of(p.toAffine().y % 2n === 0n ? 2 : 3), numberBytes(p.toAffine().x)])));

export function unpackKeys(packed: Uint8Array): string {
  if (packed.length === 0 || packed.length % 33 !== 0) throw new Error("not a list of keys");
  const Fp = bn254.fields.Fp;
  const keys = Array.from({ length: packed.length / 33 }, (_, i) => {
    const b = packed.subarray(i * 33, (i + 1) * 33);
    const x = toNumber(b.subarray(1));
    if ((b[0] !== 2 && b[0] !== 3) || x >= Fp.ORDER) throw new Error("not a key");
    const y = Fp.sqrt(Fp.add(Fp.mul(Fp.sqr(x), x), 3n)); // y² = x³ + 3, and it throws when there is none
    return Points.fromAffine({ x, y: (y % 2n === 0n) === (b[0] === 2) ? y : Fp.neg(y) });
  });
  return bytesToHex(join(pointBytes(keys)));
}

// ---------------------------------------------------------------------------
// A sheet
// ---------------------------------------------------------------------------

/** One judge's place in one judging, as the contract has it. */
export interface Seat {
  lockId: bigint;
  judge: number;
  /** Every judge's keys for this judging, in the judges' order. */
  keysHex: string[];
  entries: number;
  /** Scores go from 0 to this. */
  top: number;
  contractId?: string;
}

function contextOf(what: "purse_sheet_v1" | "purse_cover_v1", s: Seat): Uint8Array {
  const keysHash = digest(vec(s.keysHex.map((k) => bytes(hexToBytes(k)))));
  return nameOf(what, [nativeToScVal(s.lockId, { type: "u64" }), number(s.judge), number(s.entries), number(s.top), bytes(keysHash)], s.contractId);
}

/** The keys of the judges before this one minus those after, for the judges asked for. */
function mask(keys: Point[][], judge: number, entry: number, of: (k: number) => boolean = () => true): Point {
  let y = Points.ZERO;
  keys.forEach((k, i) => {
    if (i !== judge && of(i)) y = i < judge ? y.add(k[entry]) : y.subtract(k[entry]);
  });
  return y;
}

export const sheetLength = (entries: number, top: number): number => entries * (POINT + (top + 1) * (2 * POINT + 2 * NUMBER));

/** The judge's secret has to be the one behind the keys in the lock. With another, nobody could ever count. */
function own(s: Seat, secretHex: string, keys: Point[][]): bigint[] {
  const x = secretNumbers(secretHex, s.entries);
  if (!x.every((n, e) => times(G, n).equals(keys[s.judge][e]))) throw new Error("this device doesn't hold the secret for this seat");
  return x;
}

/**
 * Seals a score for every entry. For every possible score k there is a branch that says "it is k".
 * One of them is true; the rest are made up, which works because their challenges are picked first.
 * All of them together must match a hash that is only known at the end, so one has to be true, and
 * nothing in the sheet says which.
 */
export function sealSheet(s: Seat, secretHex: string, scores: number[]): Uint8Array {
  if (scores.length !== s.entries || !scores.every((n) => Number.isInteger(n) && n >= 0 && n <= s.top)) throw new Error(`give every entry a whole score from 0 to ${s.top}`);
  return seal(s, secretHex, scores);
}

/**
 * The best forgery we know, for showing that it fails: a score above the highest, in which every
 * branch is made up. Each equation holds. Only the hash gives it away.
 */
export const forgedSheet = (s: Seat, secretHex: string, scores: number[]): Uint8Array => seal(s, secretHex, scores);

function seal(s: Seat, secretHex: string, scores: number[]): Uint8Array {
  const keys = s.keysHex.map(pointsOf);
  const x = own(s, secretHex, keys);
  const context = contextOf("purse_sheet_v1", s);
  const parts: Uint8Array[] = [];
  scores.forEach((score, e) => {
    const forged = score > s.top;
    const y = mask(keys, s.judge, e);
    // The others could only do this together, and then they'd know the score anyway.
    if (y.equals(Points.ZERO)) throw new Error("the other judges' keys cancel each other, so this score wouldn't be sealed");
    y._setWindowSize(5); // many multiples of one point: prepare it once
    const t = Array.from({ length: s.top + 1 }, anyNumber);
    const c = Array.from({ length: s.top + 1 }, anyNumber);
    // a = t·G and b = t·Y + c(k - score)·G. In the true branch the second part is nothing.
    const points = [times(y, x[e]).add(times(G, BigInt(score)))];
    for (let k = 0; k <= s.top; k++) points.push(times(G, t[k]), times(y, t[k]).add(times(G, mod(c[k] * BigInt(k - score)))));
    const sealed = pointBytes(points);
    const others = c.reduce((sum, n, k) => (k === score ? sum : sum + n), 0n);
    if (!forged) c[score] = mod(challenge(sha256(join([context, u32(e), ...sealed]))) - others);
    parts.push(...sealed, ...c.flatMap((n, k) => [numberBytes(n), numberBytes(mod(t[k] + n * x[e]))]));
  });
  return join(parts);
}

/** What a judge's passkey signs: this exact sheet, for this seat. */
export function sheetChallenge(s: Pick<Seat, "lockId" | "judge" | "contractId">, sheet: Uint8Array): Uint8Array {
  return nameOf("purse_cast_v1", [nativeToScVal(s.lockId, { type: "u64" }), number(s.judge), bytes(sha256(sheet))], s.contractId);
}

/**
 * When a judge never scored, the others take the masks they share with them out of their sheets, and
 * prove that they are the right ones. It says nothing about their own scores.
 */
export function coverFor(s: Seat, secretHex: string, missing: number[]): Uint8Array {
  const keys = s.keysHex.map(pointsOf);
  const x = own(s, secretHex, keys);
  const w = x.map(anyNumber);
  const made = x.map((n, e) => {
    const shared = mask(keys, s.judge, e, (k) => missing.includes(k));
    return join(pointBytes([times(shared, n), times(G, w[e]), times(shared, w[e])]));
  });
  const bits = missing.reduce((sum, k) => sum | (1 << k), 0);
  const c = challenge(sha256(join([contextOf("purse_cover_v1", s), u32(bits), ...made])));
  return join(made.flatMap((p, e) => [p, numberBytes(mod(w[e] + c * x[e]))]));
}
