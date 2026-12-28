import type { Destination, Entry, Run } from "@purse/client";
import type { SignedTx } from "./pending";
import type { Settled } from "./settle";
import { describeSendProblem, type SendProblem } from "./wallet";

/**
 * What the pay and save pages do around a wallet transaction. It lives here, away from the
 * screens, because it decides what an organizer is told about money: a wrong "it didn't
 * happen" makes them do it twice.
 */

/** A confirmation usually takes one ledger, about 5 seconds. After this, look for ourselves. */
const SLOW_MS = 12_000;

type Delivery<T> = { kind: "answered"; value: T } | { kind: "unknown"; tx: SignedTx } | { kind: "problem"; problem: SendProblem };

/** Sign and send once. `unknown` means the wallet signed and nobody has said how it ended. */
async function deliver<T>(what: "payment" | "run" | "claim", send: (onSigned: (tx: SignedTx) => void) => Promise<T>, remember: (tx: SignedTx) => void, forget: (hash: string) => void, slowMs: number): Promise<Delivery<T>> {
  let tx: SignedTx | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let slow: () => void = () => {};
  const waited = new Promise<"slow">((resolve) => (slow = () => resolve("slow")));
  const sending = send((signed) => {
    tx = signed;
    remember(signed);
    timer = setTimeout(slow, slowMs);
  });
  try {
    const first = await Promise.race([sending.then((value) => ({ value })), waited]);
    if (first === "slow") {
      sending.catch(() => {}); // we follow the transaction itself from here
      return { kind: "unknown", tx: tx! };
    }
    if (tx) forget((tx as SignedTx).hash);
    return { kind: "answered", value: first.value };
  } catch (e) {
    const problem = describeSendProblem(e, tx !== null, what);
    if (problem.kind === "unknown" && tx) return { kind: "unknown", tx };
    if (tx) forget((tx as SignedTx).hash);
    return { kind: "problem", problem };
  } finally {
    clearTimeout(timer);
  }
}

export type PayResult =
  | { kind: "paid"; txHash: string }
  | { kind: "refused"; txHash: string }
  /** Some of these winners are no longer waiting: this payment or an earlier one paid them. */
  | { kind: "already" }
  | { kind: "links-replaced" }
  | { kind: "address-changed" }
  | { kind: "problem"; message: string; topUp?: boolean }
  /** The page was left while waiting. */
  | { kind: "left" };

export interface PaySteps {
  /** The run as it is on-chain now. Rejects or gives null when it can't be read. */
  readRun: () => Promise<Run | null>;
  settle: (tx: SignedTx, overtaken: () => Promise<boolean>) => Promise<Settled>;
  forget: (hash: string) => void;
  /** Called when the answer takes long, to say so on screen. */
  onUnknown: () => void;
}

const readNow = (s: Pick<PaySteps, "readRun">) => s.readRun().catch(() => null);
const someDone = (run: Run, winners: number[]) => winners.some((i) => run.entries[i]?.status !== "pending");

/** A payment attempt ended without paying. Look at the run before saying anything about it. */
export async function explain(message: string, winners: number[], s: Pick<PaySteps, "readRun">, topUp = false): Promise<PayResult> {
  const run = await readNow(s);
  if (!run) return { kind: "problem", topUp, message: `${message} The run can't be read right now, so reload this page before you do anything else.` };
  return someDone(run, winners) ? { kind: "already" } : { kind: "problem", topUp, message };
}

/** A payment the demo server signs. Its answer can get lost after it has paid. */
export async function demoRound(winners: number[], send: () => Promise<{ txHash: string; outcome: "paid" | "refused" }>, wording: (e: unknown) => string, s: Pick<PaySteps, "readRun">): Promise<PayResult> {
  try {
    const { txHash, outcome } = await send();
    return { kind: outcome, txHash };
  } catch (e) {
    return explain(wording(e), winners, s);
  }
}

/** Wait for a payment that was signed on this page, in another tab or before a reload. */
export async function followPayment(tx: SignedTx, winners: number[], s: PaySteps): Promise<PayResult> {
  s.onUnknown();
  const end = await s.settle(tx, async () => {
    const run = await readNow(s);
    return run !== null && someDone(run, winners);
  });
  if (end.status === "stopped") return { kind: "left" };
  s.forget(tx.hash);
  switch (end.status) {
    case "success":
      // A refusal is a successful transaction that paid nobody.
      return { kind: Array.isArray(end.value) && end.value[0] === "Refused" ? "refused" : "paid", txHash: tx.hash };
    case "overtaken":
      return { kind: "already" };
    case "failed":
      return explain("The network turned this payment down, so it had no effect. You can try again.", winners, s);
    case "never":
      return explain("The network never accepted this payment, and it can't go through any more. You can pay again.", winners, s);
    case "forgotten":
      return explain("An old payment from this browser can't be looked up any more. The list below shows the run as it is on-chain.", winners, s);
  }
}

function sameDestination(a: Destination, b: Destination): boolean {
  if (a.kind === "claim") return b.kind === "claim" && a.pubkeyHex === b.pubkeyHex;
  if (b.kind === "claim" || a.address !== b.address) return false;
  return (a.kind === "muxed" ? a.id : null) === (b.kind === "muxed" ? b.id : null);
}

export async function payRound(
  entries: Entry[],
  s: PaySteps & {
    pending: () => (SignedTx & { entries: number[] }) | null;
    remember: (tx: SignedTx) => void;
    send: (onSigned: (tx: SignedTx) => void) => Promise<{ txHash: string; refused: boolean }>;
    slowMs?: number;
  },
): Promise<PayResult> {
  const winners = entries.map((e) => e.index);
  const earlier = s.pending();
  if (earlier) return followPayment(earlier, earlier.entries, s);

  const run = await readNow(s);
  if (!run) return { kind: "problem", message: "Stellar testnet can't be reached, so this payment wasn't sent. Try again in a moment." };
  if (someDone(run, winners)) return { kind: "already" };
  // Pay only what is on screen. Another tab may have changed a winner's address, and paying a
  // replaced link would lock the prize behind a key nobody was given.
  const changed = entries.filter((e) => !sameDestination(e.destination, run.entries[e.index].destination));
  if (changed.some((e) => e.destination.kind === "claim")) return { kind: "links-replaced" };
  if (changed.length > 0) return { kind: "address-changed" };

  const end = await deliver("payment", s.send, s.remember, s.forget, s.slowMs ?? SLOW_MS);
  if (end.kind === "answered") return { kind: end.value.refused ? "refused" : "paid", txHash: end.value.txHash };
  if (end.kind === "unknown") return followPayment(end.tx, winners, s);
  const { kind, message } = end.problem;
  if (kind === "cancelled") return { kind: "problem", message };
  return explain(message, winners, s, kind === "no-account" || kind === "low-balance");
}

export type SaveResult = { kind: "saved"; runId: bigint; txHash: string } | { kind: "problem"; message: string; topUp?: boolean } | { kind: "left" };

export interface SaveSteps {
  settle: (tx: SignedTx) => Promise<Settled>;
  forget: (hash: string) => void;
}

/** Wait until it's certain whether a signed run was saved. */
export async function followSave(tx: SignedTx, s: SaveSteps): Promise<SaveResult> {
  const end = await s.settle(tx);
  if (end.status === "stopped") return { kind: "left" };
  s.forget(tx.hash);
  if (end.status === "success" && typeof end.value === "bigint") return { kind: "saved", runId: end.value, txHash: tx.hash };
  if (end.status === "failed" || end.status === "never") return { kind: "problem", message: "The network didn't accept this run, and it can't go through any more. You can save it again." };
  return { kind: "problem", message: "A run signed earlier in this browser can't be looked up any more. If you know its number, open it before you save the list again." };
}

export async function saveRun(s: SaveSteps & { remember: (tx: SignedTx) => void; send: (onSigned: (tx: SignedTx) => void) => Promise<{ runId: bigint; txHash: string }>; slowMs?: number }): Promise<SaveResult> {
  const end = await deliver("run", s.send, s.remember, s.forget, s.slowMs ?? SLOW_MS);
  if (end.kind === "answered") return { kind: "saved", ...end.value };
  if (end.kind === "unknown") return followSave(end.tx, s);
  return { kind: "problem", message: end.problem.message, topUp: end.problem.kind === "no-account" || end.problem.kind === "low-balance" };
}

export type ClaimResult =
  /** `txHash` is null when only the contract could say that it went through. */
  | { kind: "claimed"; txHash: string | null }
  /** Someone else holding the link was first, or the organizer took the prize back. */
  | { kind: "gone" }
  | { kind: "problem"; message: string }
  | { kind: "left" };

/** Claim a prize into the winner's own wallet. The contract pays a prize once, so the prize itself has the last word. */
export async function claimPrize(
  wallet: string,
  s: {
    /** The prize as it is on-chain now. Rejects or gives null when it can't be read. */
    readPrize: () => Promise<Pick<Entry, "status" | "claimTo"> | null>;
    settle: (tx: SignedTx, overtaken: () => Promise<boolean>) => Promise<Settled>;
    send: (onSigned: (tx: SignedTx) => void) => Promise<{ txHash: string }>;
    onSigned: () => void;
    onUnknown: () => void;
    slowMs?: number;
  },
): Promise<ClaimResult> {
  const read = () => s.readPrize().catch(() => null);
  const after = async (message: string): Promise<ClaimResult> => {
    const prize = await read();
    if (prize?.status === "claimed" && prize.claimTo === wallet) return { kind: "claimed", txHash: null };
    if (prize && prize.status !== "held") return { kind: "gone" };
    return { kind: "problem", message };
  };
  const end = await deliver("claim", s.send, s.onSigned, () => {}, s.slowMs ?? SLOW_MS);
  if (end.kind === "answered") return { kind: "claimed", txHash: end.value.txHash };
  if (end.kind === "problem") return end.problem.kind === "cancelled" ? { kind: "problem", message: end.problem.message } : after(end.problem.message);
  s.onUnknown();
  const settled = await s.settle(end.tx, async () => {
    const prize = await read();
    return prize !== null && prize.status !== "held";
  });
  if (settled.status === "stopped") return { kind: "left" };
  if (settled.status === "success") return { kind: "claimed", txHash: end.tx.hash };
  return after("The network didn't take this claim, and it can't go through any more. You can try again.");
}
