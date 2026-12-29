import { hash } from "@stellar/stellar-sdk";
import { areProven, packKeys, unpackKeys, type BallotKeys } from "@purse/client/ballot";
import { bytesToHex, hexToBytes } from "@purse/client/encoding";
import { CODE_ENTRIES, makeBallotKeys } from "./ballotSecrets";
import { fromBase64Url, toBase64Url } from "./base64url";

/**
 * What a judge sends to the organizer: their passkey's public key and the name to show in public.
 * One line of text, so it fits in a chat message. Every part is base64url and nothing in it is secret.
 *
 * `purse-judge.1.<key>.<name>` can only sign a list. `purse-judge.2.<key>.<ballot>.<name>` can also
 * score in secret: <ballot> is the judge's public ballot keys, packed, and the 96 bytes that prove them.
 */
export const JUDGE_CODE_PREFIX = "purse-judge.1.";
const BALLOT_CODE_PREFIX = "purse-judge.2.";
/** The contract takes names of 1 to 64 bytes. */
export const MAX_JUDGE_NAME_BYTES = 64;
const PROOF_BYTES = 96;
/** A packed key is 33 bytes. */
const BALLOT_BYTES = CODE_ENTRIES * 33 + PROOF_BYTES;
const base64Length = (bytes: number) => Math.ceil((bytes * 4) / 3);
/** The longest code there can be: version 2 with the longest name. */
export const MAX_JUDGE_CODE = BALLOT_CODE_PREFIX.length + base64Length(65) + base64Length(BALLOT_BYTES) + base64Length(MAX_JUDGE_NAME_BYTES) + 2;

export interface JudgeIdentity {
  name: string;
  /** An uncompressed P-256 point, as 130 hex characters. */
  keyHex: string;
  /** Only a version 2 code has them. */
  ballot?: BallotKeys;
}

/** 80 bits. With 32, somebody could make keys until the mark of their own looked like a judge's. */
const MARK_DIGITS = 20;

/**
 * The mark judges and the organizer compare, in groups of four. With ballot keys it covers them and
 * the passkey, because swapping either one is an attack. Without them it is the passkey's first bytes.
 */
export function keyMark(of: string | { keyHex: string; keysHex?: string }): string {
  const { keyHex, keysHex } = typeof of === "string" ? { keyHex: of, keysHex: undefined } : of;
  const digits = keysHex ? bytesToHex(Uint8Array.from(hash(Buffer.from(hexToBytes(keyHex + keysHex)) as never))) : keyHex.slice(2);
  return digits.slice(0, MARK_DIGITS).replace(/(.{4})(?=.)/g, "$1 ");
}

/** What a pasted mark, or a whole judge code, says about the judges of a lock. */
export type MarkCheck = { kind: "unreadable" } | { kind: "nobody" } | { kind: "own" } | { kind: "judge"; seat: number };

/**
 * A judge's scores are safe as long as one other judge is a real person who doesn't help to read them. So a
 * judge asks one they know for their mark, over a channel the sponsor doesn't control, and compares it here.
 */
export function checkMark(pasted: string, marks: string[], ownSeat: number): MarkCheck {
  const code = parseJudgeCode(pasted);
  const digits = code.ok ? keyMark({ keyHex: code.judge.keyHex, keysHex: code.judge.ballot?.keysHex }) : /(?<![0-9a-f])(?:[0-9a-f]{4}[ -]?){4}[0-9a-f]{4}(?![0-9a-f])/i.exec(pasted)?.[0];
  if (!digits) return { kind: "unreadable" };
  const plain = (mark: string) => mark.replace(/[^0-9a-f]/gi, "").toLowerCase();
  const seat = marks.findIndex((m) => plain(m) === plain(digits));
  return seat < 0 ? { kind: "nobody" } : seat === ownSeat ? { kind: "own" } : { kind: "judge", seat };
}

/** Which passkey the next code will use: `older`, unless there is none or a new one was asked for. */
export interface PasskeyChoice<K> {
  older: K | null;
  fresh: boolean;
}

export function passkeyChoice<K>(state: PasskeyChoice<K>, action: { type: "new" } | { type: "old" } | { type: "made"; judge: K }): PasskeyChoice<K> {
  if (action.type === "made") return { older: action.judge, fresh: false };
  return { ...state, fresh: action.type === "new" };
}

export type ParsedJudgeCode = { ok: true; judge: JudgeIdentity } | { ok: false; error: string };

const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;
/** Only the alphabet of base64url, and only text that encodes back to itself. Nothing is skipped silently. */
function exactly(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const bytes = fromBase64Url(text);
  return toBase64Url(bytes) === text ? bytes : null;
}

/** Control characters, invisible formatting and line breaks. A name is shown in public, and must read as it is typed. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** Why a name can't be used, or null. The name is judged as it will be stored: trimmed. */
export function judgeNameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Add your name";
  if (UNSAFE.test(trimmed)) return "Use letters, numbers and spaces only, with no line breaks or hidden characters";
  if (utf8Bytes(trimmed) > MAX_JUDGE_NAME_BYTES) return `Use at most ${MAX_JUDGE_NAME_BYTES} bytes. A letter with an accent or an emoji takes more than one`;
  return null;
}

const KEY_HEX = /^04[0-9a-f]{128}$/;

export function encodeJudgeCode(judge: JudgeIdentity): string {
  const problem = judgeNameProblem(judge.name);
  if (problem) throw new Error(problem);
  if (!KEY_HEX.test(judge.keyHex)) throw new Error("not an uncompressed P-256 key");
  const key = toBase64Url(hexToBytes(judge.keyHex));
  const name = toBase64Url(new TextEncoder().encode(judge.name.trim()));
  if (!judge.ballot) return `${JUDGE_CODE_PREFIX}${key}.${name}`;
  const ballot = Uint8Array.from([...packKeys(judge.ballot.keysHex), ...hexToBytes(judge.ballot.proofHex)]);
  if (ballot.length !== BALLOT_BYTES) throw new Error("not the ballot keys of a judge code");
  return `${BALLOT_CODE_PREFIX}${key}.${toBase64Url(ballot)}.${name}`;
}

/** A new code, with ballot keys that no earlier code had. None is made if the browser won't keep the secret. */
export function newJudgeCode(name: string, keyHex: string): { ok: true; code: string } | { ok: false; error: string } {
  let ballot: BallotKeys;
  try {
    ballot = makeBallotKeys(keyHex);
  } catch {
    return { ok: false, error: "This browser won't keep the secret that seals your scores, so no code was made. Leave private browsing or allow this site to keep data, then try again." };
  }
  return { ok: true, code: encodeJudgeCode({ name, keyHex, ballot }) };
}

/** The ballot keys in a code, or null when the bytes aren't keys and a proof. */
function readBallot(part: string): BallotKeys | null {
  const bytes = exactly(part);
  if (!bytes || bytes.length !== BALLOT_BYTES) return null;
  try {
    return { keysHex: unpackKeys(bytes.subarray(0, -PROOF_BYTES)), proofHex: bytesToHex(bytes.subarray(-PROOF_BYTES)) };
  } catch {
    return null;
  }
}

/** Reads one code. Anything that isn't exactly a code is refused, with the reason in plain words. */
export function parseJudgeCode(input: string): ParsedJudgeCode {
  const no = (error: string): ParsedJudgeCode => ({ ok: false, error });
  const code = input.trim();
  if (code === "") return no("That line is empty");
  if (code.length > MAX_JUDGE_CODE) return no("That is too long to be a judge code");
  const parts = code.split(".");
  if (parts[0] !== "purse-judge") return no("That doesn't look like a judge code. It starts with purse-judge");
  if (parts[1] !== "1" && parts[1] !== "2") return no("This code is from a different version of Purse. Ask the judge to make a new one on this site");
  const sealed = parts[1] === "2";
  if (parts.length !== (sealed ? 5 : 4)) return no("This code is damaged: a part is missing or extra. Ask the judge to send it again");
  const key = exactly(parts[2]);
  if (!key || key.length !== 65 || key[0] !== 4) return no("This code is damaged: the passkey in it isn't valid. Ask the judge to send it again");
  const nameBytes = exactly(parts[parts.length - 1]);
  if (!nameBytes) return no("This code is damaged: the name in it can't be read. Ask the judge to send it again");
  let name: string;
  try {
    name = new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
  } catch {
    return no("This code is damaged: the name in it can't be read. Ask the judge to send it again");
  }
  if (name !== name.trim()) return no("This code is damaged: the name in it has spaces at its ends");
  const problem = judgeNameProblem(name);
  if (problem) return no(name === "" ? "This code has no name in it" : utf8Bytes(name) > MAX_JUDGE_NAME_BYTES ? "The name in this code is longer than 64 bytes" : "The name in this code has hidden or control characters");
  const keyHex = bytesToHex(key);
  if (!sealed) return { ok: true, judge: { name, keyHex } };
  const ballot = readBallot(parts[3]);
  if (!ballot) return no("This code is damaged: the ballot keys in it can't be read. Ask the judge to send it again");
  if (!areProven(ballot, keyHex)) return no("The ballot keys in this code don't belong to its passkey. Ask the judge to make a new one on this site");
  return { ok: true, judge: { name, keyHex, ballot } };
}

/** What went wrong when the device was asked for a passkey, in words a judge can act on. */
export function judgePasskeyProblem(error: unknown): string {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "AbortError") return "No passkey was made. You closed the box, or it took too long. Press the button to try again.";
  if (name === "NotSupportedError" || name === "SecurityError") return "This browser or device can't make the kind of passkey Purse needs. Try Chrome, Safari or Edge on a phone or laptop with a fingerprint, face or screen lock.";
  return "The device didn't give a passkey. Try again, or try another browser.";
}
