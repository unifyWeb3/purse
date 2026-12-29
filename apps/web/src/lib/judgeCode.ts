import { fromBase64Url, toBase64Url } from "./base64url";

/**
 * What a judge sends to the organizer: their passkey's public key and the name to show in public.
 * One line of text, so it fits in a chat message: `purse-judge.1.<key>.<name>`, where both parts
 * are base64url. Nothing in it is secret.
 */
export const JUDGE_CODE_PREFIX = "purse-judge.1.";
/** The contract takes names of 1 to 64 bytes. */
export const MAX_JUDGE_NAME_BYTES = 64;

export interface JudgeIdentity {
  name: string;
  /** An uncompressed P-256 point, as 130 hex characters. */
  keyHex: string;
}

/** A key told apart by its first bytes, so a judge and the organizer can compare what they see. */
export const keyMark = (keyHex: string): string => keyHex.slice(2, 10);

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
  return `${JUDGE_CODE_PREFIX}${toBase64Url(Uint8Array.from(Buffer.from(judge.keyHex, "hex")))}.${toBase64Url(new TextEncoder().encode(judge.name.trim()))}`;
}

/** Reads one code. Anything that isn't exactly a code is refused, with the reason in plain words. */
export function parseJudgeCode(input: string): ParsedJudgeCode {
  const no = (error: string): ParsedJudgeCode => ({ ok: false, error });
  const code = input.trim();
  if (code === "") return no("That line is empty");
  if (code.length > 300) return no("That is too long to be a judge code");
  const parts = code.split(".");
  if (parts[0] !== "purse-judge") return no("That doesn't look like a judge code. It starts with purse-judge");
  if (parts[1] !== "1") return no("This code is from a different version of Purse. Ask the judge to make a new one on this site");
  if (parts.length !== 4) return no("This code is damaged: it should have four parts. Ask the judge to send it again");
  const key = exactly(parts[2]);
  if (!key || key.length !== 65 || key[0] !== 4) return no("This code is damaged: the passkey in it isn't valid. Ask the judge to send it again");
  const nameBytes = exactly(parts[3]);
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
  return { ok: true, judge: { name, keyHex: Buffer.from(key).toString("hex") } };
}

/** What went wrong when the device was asked for a passkey, in words a judge can act on. */
export function judgePasskeyProblem(error: unknown): string {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "AbortError") return "No passkey was made. You closed the box, or it took too long. Press the button to try again.";
  if (name === "NotSupportedError" || name === "SecurityError") return "This browser or device can't make the kind of passkey Purse needs. Try Chrome, Safari or Edge on a phone or laptop with a fingerprint, face or screen lock.";
  return "The device didn't give a passkey. Try again, or try another browser.";
}
