import { bytesToHex, hexToBytes } from "@purse/client/encoding";
import { rawSignature, type Assertion } from "@purse/client/clasp";
import { fromBase64Url } from "./base64url";

/**
 * A judge's passkey. The private half never leaves their device; what is kept here is public: the
 * key the contract knows them by, and the name the browser gave the passkey.
 */
export interface DeviceJudge {
  keyHex: string;
  credentialId: string;
}

/** The start of a public key: short enough to read out, so an organizer and a judge can compare it. */
export const markOf = (keyHex: string): string => keyHex.slice(2, 10);

const STORE = "purse.judge-keys.v1";
const TIMEOUT_MS = 120_000;
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function judgesOnThisDevice(): DeviceJudge[] {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? "[]") as unknown;
    return Array.isArray(kept) ? kept.filter((k): k is DeviceJudge => /^04[0-9a-f]{128}$/.test(k?.keyHex) && typeof k?.credentialId === "string") : [];
  } catch {
    return [];
  }
}

export const canBeJudge = (): boolean => typeof window !== "undefined" && "PublicKeyCredential" in window;

/** Asks the device for a new passkey. Must run straight from a click. */
export async function makeJudgeKey(name: string): Promise<DeviceJudge> {
  const made = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Purse" },
      user: { id: random(16), name: `Judge: ${name}`, displayName: `Judge: ${name}` },
      challenge: random(32),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // P-256, the one the contract can check
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      timeout: TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  const spki = (made?.response as AuthenticatorAttestationResponse | undefined)?.getPublicKey?.();
  if (!made || !spki || spki.byteLength < 65) throw new Error("this browser didn't give the passkey's public key");
  const judge = { keyHex: bytesToHex(new Uint8Array(spki).subarray(-65)), credentialId: made.id };
  try {
    localStorage.setItem(STORE, JSON.stringify([judge, ...judgesOnThisDevice()].slice(0, 50)));
  } catch {
    // Private windows can refuse. The passkey itself is in the device, which can still find it.
  }
  return judge;
}

/** Asks for a fingerprint, face or screen lock over these 32 bytes. */
export async function approve(challenge: Uint8Array, credentialId?: string): Promise<Assertion> {
  const got = (await navigator.credentials.get({
    publicKey: {
      challenge: Uint8Array.from(challenge),
      userVerification: "required",
      allowCredentials: credentialId ? [{ type: "public-key", id: Uint8Array.from(fromBase64Url(credentialId)) }] : [],
      timeout: TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  if (!got) throw new Error("no approval");
  const r = got.response as AuthenticatorAssertionResponse;
  return { authenticatorData: new Uint8Array(r.authenticatorData), clientData: new Uint8Array(r.clientDataJSON), signature: rawSignature(new Uint8Array(r.signature)) };
}

/** Was this approval made by the judge the contract knows? Asked before anything is sent. */
export async function isBy(keyHex: string, a: Assertion): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(hexToBytes(keyHex)), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(a.clientData)));
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Uint8Array.from(a.signature), Uint8Array.from([...a.authenticatorData, ...digest]));
}
