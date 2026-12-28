import type { Entry, Run } from "@purse/client";
import { formatUsdCents, nameList, pluralize } from "./format";
import type { Tone } from "./entryView";
import type { CheckResult } from "./readiness";

/**
 * What each winner's row says. One payment is one transaction, so every row in it moves together:
 * no row is ever ahead of the others. All of it comes from state the page really has.
 */
export type RowPhase = "checking" | "ready" | "claim" | "blocked" | "unchecked" | "paying" | "confirming" | "paid" | "held";
export type PaymentPhase = "idle" | "paying" | "confirming";

/** `signed`: the wallet has signed it, or an earlier signed payment is being followed. `slow`: the network was slow to answer. */
export function paymentPhase(s: { paying: boolean; signed: boolean; slow: boolean }): PaymentPhase {
  if (!s.paying) return "idle";
  return s.signed || s.slow ? "confirming" : "paying";
}

export function rowPhase(p: { entry: Pick<Entry, "status">; check: CheckResult | undefined; inRound: boolean; claim: boolean; payment: PaymentPhase }): RowPhase {
  if (p.entry.status === "paid") return "paid";
  if (p.entry.status === "held") return "held";
  if (p.inRound && p.payment !== "idle") return p.payment;
  if (!p.check || p.check.status === "checking") return "checking";
  if (p.check.status === "ready") return p.claim ? "claim" : "ready";
  return p.check.status === "blocked" ? "blocked" : "unchecked";
}

export const ROW_LABEL: Record<RowPhase, { tone: Tone; label: string; busy?: boolean }> = {
  checking: { tone: "muted", label: "Checking…", busy: true },
  ready: { tone: "ok", label: "Ready" },
  claim: { tone: "accent", label: "Claim link" },
  blocked: { tone: "bad", label: "Blocked" },
  unchecked: { tone: "warn", label: "Could not check" },
  paying: { tone: "muted", label: "Paying…", busy: true },
  confirming: { tone: "muted", label: "Confirming…", busy: true },
  paid: { tone: "ok", label: "Paid" },
  held: { tone: "accent", label: "Waiting to be claimed" },
};

const cents = (list: { usdCents: bigint }[]) => formatUsdCents(list.reduce((a, e) => a + e.usdCents, 0n));

/** The line beside the button when paying is possible. It never says everything is ready while someone is left out. */
export function readyLine(ready: Entry[], blocked: Entry[], errored: Entry[]): string {
  if (blocked.length === 0 && errored.length === 0) return "Everything is ready.";
  const parts = [`Ready: ${pluralize(ready.length, "winner")}, ${cents(ready)}.`];
  if (blocked.length > 0) parts.push(`${blocked.length} blocked: ${nameList(blocked)}, ${cents(blocked)}.`);
  if (errored.length > 0) parts.push(`${errored.length} could not be checked: ${nameList(errored)}, ${cents(errored)}.`);
  return parts.join(" ");
}

/** The one line a screen reader gets, changing only when the state does. */
export function announcement(s: { phase: PaymentPhase; round: number; checking: number; demo: boolean; text: string }): string {
  if (s.phase === "confirming") return "Confirming the payment on Stellar.";
  if (s.phase === "paying") return `Paying ${pluralize(s.round, "winner")}. ${s.demo ? "Waiting for the network." : "Waiting for your wallet."}`;
  if (s.checking > 0) return `Checking ${pluralize(s.checking, "address", "addresses")}.`;
  return s.text;
}

/** Does the run on screen already hold this payment? Until it does, the page can't say who was paid. */
export function isOnScreen(run: Pick<Run, "entries">, paid: Iterable<number>): boolean {
  return [...paid].every((i) => run.entries[i]?.status !== "pending");
}

/** After a payment: who has the money, whose prize waits in the contract, and what is still to do. */
export function resultHeadline(run: Pick<Run, "entries">): { title: string; rest: string | null } {
  const waiting = run.entries.filter((e) => e.status === "pending");
  const held = run.entries.filter((e) => e.status === "held");
  const arrived = run.entries.filter((e) => e.status === "paid" || e.status === "claimed");
  const paid = `Paid ${cents(arrived)} to ${pluralize(arrived.length, "winner")}`;
  const claims = `${cents(held)} waits for`;
  return {
    title: held.length === 0 ? paid : arrived.length === 0 ? `${claims} ${pluralize(held.length, "winner")} to claim` : `${paid}, ${claims} ${held.length} more`,
    rest: waiting.length > 0 ? `${cents(waiting)} still to pay: ${nameList(waiting)}` : null,
  };
}
