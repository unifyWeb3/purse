import { FeeTooHighError, UnexpectedAuthorizationError, wasNotApplied } from "@purse/client";
import { formatXlmRounded, quoteStroops } from "./format";
import { parseJudgeCode, type JudgeIdentity } from "./judgeCode";
import type { SignedTx } from "./pending";
import type { Settled } from "./settle";

/** The limits of the Clasp contract (contracts/clasp/src/lib.rs). */
export const MAX_JUDGES = 9;
export const MAX_EVENT_NAME_BYTES = 64;
export const LONGEST_DAYS = 150;
export const DEFAULT_DAYS = 14;
/** More XLM than the promise needs now, so a price that falls before the judging doesn't leave it short. */
export const CUSHION_PERCENT = 20n;

const DAY = 86_400;

/** Why the name of the event can't be used, or null. The contract counts bytes, not letters. */
export function eventNameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Give the event a name";
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(trimmed)) return "Use letters, numbers and spaces only";
  if (new TextEncoder().encode(trimmed).length > MAX_EVENT_NAME_BYTES) return `Use at most ${MAX_EVENT_NAME_BYTES} bytes. A letter with an accent or an emoji takes more than one`;
  return null;
}

export interface JudgeLineProblem {
  /** Counted from 1 in what was pasted, blank lines included, as the person sees it. */
  line: number;
  text: string;
  message: string;
}

/** Names that read the same: width and compatibility forms, capitals and spacing don't tell people apart. */
const nameKey = (name: string): string => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Reads what was pasted, one code per line. Good codes are added, in order, behind the judges already
 * there. Every line that can't be added is named with its reason, and nothing is dropped silently.
 */
export function readJudgeLines(text: string, existing: JudgeIdentity[]): { added: JudgeIdentity[]; problems: JudgeLineProblem[] } {
  const added: JudgeIdentity[] = [];
  const problems: JudgeLineProblem[] = [];
  const all = [...existing];
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === "") return;
    const fail = (message: string) => problems.push({ line: i + 1, text: line, message });
    const parsed = parseJudgeCode(line);
    if (!parsed.ok) return fail(parsed.error);
    const same = all.find((j) => j.keyHex === parsed.judge.keyHex);
    if (same) return fail(`This is the same passkey as ${same.name}. Each judge needs their own`);
    const namesake = all.find((j) => nameKey(j.name) === nameKey(parsed.judge.name));
    if (namesake) return fail(`A judge is already called ${namesake.name}. If this is someone else, ask them for a code with a different name`);
    if (all.length >= MAX_JUDGES) return fail(`A lock has at most ${MAX_JUDGES} judges`);
    all.push(parsed.judge);
    added.push(parsed.judge);
  });
  return { added, problems };
}

/** More than half of the judges. */
export const majority = (judges: number): number => Math.floor(judges / 2) + 1;

/** What the organizer picked, if it still fits; otherwise a majority. */
export function neededSignatures(choice: number | null, judges: number): number {
  return choice !== null && choice >= 1 && choice <= judges ? choice : majority(judges);
}

export function parseDays(text: string): { ok: true; days: number } | { ok: false; error: string } {
  const typed = text.trim();
  if (!/^\d{1,4}$/.test(typed)) return { ok: false, error: `Enter a whole number of days, from 1 to ${LONGEST_DAYS}` };
  const days = Number(typed);
  return days >= 1 && days <= LONGEST_DAYS ? { ok: true, days } : { ok: false, error: `Use 1 to ${LONGEST_DAYS} days` };
}

/**
 * Unix seconds of the deadline. The contract measures its 150 days from the network's clock, which
 * can be a few seconds behind this device, so the longest choice stops a little short of that.
 */
export function decideByFor(days: number, nowSeconds: number): number {
  return nowSeconds + days * DAY - (days >= LONGEST_DAYS ? 600 : 0);
}

/** The XLM to lock: what the promise costs at this price, plus the cushion, rounded up. */
export function lockStroops(cents: bigint, medianPrice: bigint): bigint {
  const now = quoteStroops(cents, medianPrice);
  return now + (now * CUSHION_PERCENT + 99n) / 100n;
}

export interface LockFacts {
  working: boolean;
  /** A lock this browser signed whose end isn't known yet. */
  unknown: boolean;
  /** The network says that lock went through, but not which lock it made. */
  maybeLocked?: boolean;
  nameProblem: string | null;
  cents: bigint | null;
  judges: number;
  daysOk: boolean;
  hasPrice: boolean;
  hasWallet: boolean;
  /** XLM the wallet can spend, when known, and the XLM the lock needs. */
  spendable: bigint | null;
  stroops: bigint | null;
}

/** Why the Lock button can't be pressed yet, in words, or null. */
export function lockBlocker(f: LockFacts): string | null {
  if (f.working) return "Locking. Keep this page open.";
  if (f.maybeLocked) return "Your money may already be locked. Don't lock again";
  if (f.unknown) return "A lock you signed may still go through. Wait for it before locking again";
  if (f.nameProblem) return "Give the event a name first";
  if (f.cents === null) return "Enter the prizes in total, in dollars";
  if (f.judges === 0) return "Add at least one judge";
  if (!f.daysOk) return "Choose between 1 and 150 days to decide";
  if (!f.hasPrice) return "Purse has no price it trusts right now, so it can't say how much XLM to lock";
  if (!f.hasWallet) return "Connect a wallet to lock";
  if (f.spendable !== null && f.stroops !== null && f.spendable < f.stroops) return `Your wallet can spend ${formatXlmRounded(f.spendable)} XLM, and the lock needs about ${formatXlmRounded(f.stroops)}`;
  return null;
}

export type LockProblem = {
  /** `unknown` is the only kind where the lock may still happen. It must never read as a failure. */
  kind: "unknown" | "failed" | "not-sent" | "cancelled";
  message: string;
  topUp?: boolean;
};

/** What happened to a lock that didn't finish. Whether it can still go through is decided by facts, not by words. */
export function lockProblem(error: unknown, signed: boolean): LockProblem {
  if (signed) {
    return wasNotApplied(error)
      ? { kind: "failed", message: "The network turned this lock down, so no money moved. The price may have moved while you were signing. You can try again." }
      : { kind: "unknown", message: "Your wallet signed the lock, but the network hasn't said yet whether it went through. It may still go through, so don't lock again. This page keeps checking." };
  }
  if (error instanceof FeeTooHighError) return { kind: "not-sent", message: `The network wants up to ${formatXlmRounded(error.stroops)} XLM in fees, far more than usual, so nothing was sent. Fees on testnet move. Try again later.` };
  if (error instanceof UnexpectedAuthorizationError) return { kind: "not-sent", message: "Purse stopped this before your wallet saw it, because it asked for more than it should. Nothing was sent. Don't try again until the cause is known." };
  const text = String((error as { message?: unknown } | null)?.message ?? error ?? "").toLowerCase();
  if (/account not found/.test(text)) return { kind: "not-sent", message: "This wallet isn't on Stellar testnet yet, so nothing was sent. It needs test XLM first.", topUp: true };
  if (/balance is not sufficient|resulting balance|insufficient/.test(text)) return { kind: "not-sent", message: "Your wallet doesn't have enough XLM, so nothing was sent.", topUp: true };
  if (/cancel|closed|reject|denied|declined|dismiss|abort/.test(text)) return { kind: "cancelled", message: "Signing was cancelled, so nothing was sent." };
  if (/too little xlm/.test(text)) return { kind: "not-sent", message: "The price moved before this could be sent, and the amount is no longer enough. Nothing was sent. Look at the new amount and lock again." };
  if (/no price it trusts/.test(text)) return { kind: "not-sent", message: "Purse has no price it trusts right now, so nothing was sent. Try again in a few minutes." };
  return { kind: "not-sent", message: "Something went wrong before signing, so nothing was sent. Try again." };
}

export type LockEnd = { kind: "open"; id: bigint } | { kind: "maybe" } | { kind: "problem"; message: string };

/** What a signed lock's end means. Success without a lock number is unknown: the money may be locked. */
export function lockEnd(end: Exclude<Settled, { status: "stopped" }>): LockEnd {
  if (end.status === "success") return typeof end.value === "bigint" ? { kind: "open", id: end.value } : { kind: "maybe" };
  return { kind: "problem", message: end.status === "forgotten" ? "A lock signed earlier in this browser can't be looked up any more. If you know its number, open the lock page for it before you lock again." : "The network didn't accept this lock, so no money moved. You can lock again." };
}

/** Another tab may have signed a lock since this page opened. That one is waited for, and nothing is sent. */
export async function sendUnlessPending(follow: (tx: SignedTx) => Promise<void>, send: () => Promise<void>): Promise<void> {
  const earlier = pendingLock();
  await (earlier ? follow(earlier) : send());
}

const KEY = "purse.pending-lock.v1";

/** Every kept lock. A browser may still hold a single one, kept without a list. */
function pendingLocks(): SignedTx[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return ((Array.isArray(kept) ? kept : [kept]) as (Partial<SignedTx> | null)[]).flatMap((t) =>
      t && typeof t.hash === "string" && /^[0-9a-f]{64}$/.test(t.hash) && (t.validUntil === null || typeof t.validUntil === "number") ? [{ hash: t.hash, validUntil: t.validUntil }] : [],
    );
  } catch {
    return [];
  }
}

function keepLocks(list: SignedTx[]): void {
  try {
    if (list.length > 0) localStorage.setItem(KEY, JSON.stringify(list.slice(-20)));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is off: this tab still waits for its own lock.
  }
}

/** Locks the wallet signed and the network hasn't confirmed. Kept (the hash is public) so a reload waits instead of locking twice. */
export const rememberLock = (tx: SignedTx): void => keepLocks([...pendingLocks().filter((t) => t.hash !== tx.hash), tx]);
export const forgetLock = (hash: string): void => keepLocks(pendingLocks().filter((t) => t.hash !== hash));
export const pendingLock = (): SignedTx | null => pendingLocks()[0] ?? null;
