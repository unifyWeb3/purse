import { StrKey } from "@stellar/stellar-sdk";
import type { Destination } from "@purse/client";
import { parseAddressInput } from "./address";
import { shortAddress } from "./format";
import type { Tone } from "./entryView";
import { BLOCKED_MEMO_FLAG_DETAIL, type CheckResult } from "./readiness";

/** What was typed or pasted into the address box. Checking the network comes after this. */
export type AddressInput =
  | { kind: "empty" }
  | { kind: "secret" }
  | { kind: "contract" }
  | { kind: "invalid"; length: number }
  | { kind: "account"; address: string; destination: Extract<Destination, { kind: "wallet" | "muxed" }> };

/** Spaces, line breaks and quotes come along when an address is copied from a page or a chat. */
export function cleanAddress(raw: string): string {
  return raw.replace(/[\s"'`]/g, "");
}

/** A secret key, valid or one letter off. It is never shown, stored or sent anywhere. */
export function looksLikeSecret(raw: string): boolean {
  const text = cleanAddress(raw);
  return StrKey.isValidEd25519SecretSeed(text) || /^S[A-Z2-7]{55}$/.test(text);
}

export function readAddressInput(raw: string): AddressInput {
  const text = cleanAddress(raw);
  if (text === "") return { kind: "empty" };
  if (looksLikeSecret(text)) return { kind: "secret" };
  if (StrKey.isValidContract(text) || StrKey.isValidMuxedContract(text)) return { kind: "contract" };
  const parsed = parseAddressInput(text);
  if (parsed.ok) return { kind: "account", address: text, destination: parsed.destination };
  return { kind: "invalid", length: text.length };
}

/** A whole address of any kind, so checking can start without a button. */
export function isCompleteAddress(raw: string): boolean {
  const input = readAddressInput(raw);
  return input.kind === "account" || input.kind === "contract" || input.kind === "secret";
}

export interface Verdict {
  tone: Tone;
  /** The status word beside the mark. */
  label: string;
  /** One clear sentence. */
  answer: string;
  /** What to do now. */
  next: string;
}

export function problemVerdict(input: Exclude<AddressInput, { kind: "account" }>): Verdict {
  switch (input.kind) {
    case "empty":
      return { tone: "warn", label: "Nothing to check", answer: "Paste an address to check.", next: "Copy the winner's Stellar address and paste it above. It starts with G or M." };
    case "secret":
      return {
        tone: "bad",
        label: "Secret key",
        answer: "That is a secret key, not an address. It has been cleared from the box.",
        next: "Never paste a secret key into a website. Purse didn't keep it or send it anywhere. If it belongs to a wallet you use, treat it as exposed and move your money to a new wallet. The address to check starts with G.",
      };
    case "contract":
      return {
        tone: "bad",
        label: "Not a wallet",
        answer: "That is a contract address (it starts with C, or with W when it carries an ID). Purse doesn't pay to those: many contracts can't send money on.",
        next: "Ask the winner for the wallet address that starts with G, or send them a claim link.",
      };
    case "invalid":
      return {
        tone: "bad",
        label: "Not an address",
        answer: "That is not a Stellar address.",
        next: `A wallet address starts with G and has 56 characters; an M address has 69. This has ${input.length}. Copy it again and look for a missing or changed letter.`,
      };
  }
}

/** The answer for a G or M address once the network has been asked. */
export function accountVerdict(input: Extract<AddressInput, { kind: "account" }>, result: CheckResult): Verdict {
  const d = input.destination;
  switch (result.status) {
    case "checking":
      return { tone: "muted", label: "Checking", answer: "Looking this address up on testnet…", next: "" };
    case "error":
      return {
        tone: "warn",
        label: "Not checked",
        answer: "The testnet account service didn't answer, so this address is not checked.",
        next: "Nothing is wrong with the address as far as we know. Try again in a moment.",
      };
    case "ready":
      if (result.code === "muxed_ok" && d.kind === "muxed") {
        return {
          tone: "ok",
          label: "Ready",
          answer: `Yes. This M address pays account ${shortAddress(d.address)} with ID ${d.id.toString()}.`,
          next: "A prize paid to it goes to that account with that ID, so whoever runs the account can tell whose money it is. Use it as the winner's address.",
        };
      }
      return {
        tone: "ok",
        label: "Ready",
        answer: "Yes. This account exists on testnet and can receive XLM.",
        next: "Use it as the winner's address. If it is a deposit address at an exchange, ask for a personal wallet address instead: the list below can miss one.",
      };
    case "blocked":
      if (result.code === "exchange_memo") {
        const flagged = result.detail === BLOCKED_MEMO_FLAG_DETAIL;
        return {
          tone: "bad",
          label: "Don't use",
          answer: flagged ? "No. This account says it needs a memo, and a prize payment can't carry one." : `No. This is an exchange deposit address${result.meta ? ` (${result.meta.replace(/\.$/, "").replace(/^Listed as /, "listed as ")})` : ""}. It needs a memo, and a prize payment can't carry one.`,
          next: "Don't use it. The money could be lost. Ask the winner for a personal wallet address that starts with G, an M address, or send them a claim link.",
        };
      }
      return {
        tone: "warn",
        label: "Not on testnet yet",
        answer: "Not yet. This account doesn't exist on testnet.",
        next: "It has to be funded before it can receive a prize. Ask the winner to fund it, or send them a claim link, which needs no account.",
      };
  }
}
