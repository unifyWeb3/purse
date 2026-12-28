import type { Run } from "@purse/client";
import { deployment } from "../deployment";
import { quoteStroops, STROOPS_PER_XLM } from "./format";

/** Room for the price to move between now and the payment, and for network fees. Both are shown on the page. */
export const PRICE_ROOM_PERCENT = 5n;
const FEE_ROOM = 5n * STROOPS_PER_XLM;

export interface Need {
  winners: number;
  /** What the unpaid prizes cost at this price, exactly as the contract would add them up. */
  prizes: bigint;
  room: bigint;
  total: bigint;
}

/** What the organizer's wallet should hold before paying everyone who still waits. */
export function fundingNeed(run: Pick<Run, "entries">, medianPrice: bigint): Need {
  const waiting = run.entries.filter((e) => e.status === "pending");
  const prizes = waiting.reduce((sum, e) => sum + quoteStroops(e.usdCents, medianPrice), 0n);
  const room = waiting.length === 0 ? 0n : (prizes * PRICE_ROOM_PERCENT) / 100n + FEE_ROOM;
  return { winners: waiting.length, prizes, room, total: prizes + room };
}

/**
 * Is it enough to pay now? Less than what is asked for: the price moves while a sponsor is sending, and
 * someone who sent exactly what the page asked must not be told that a little is missing. A payment that
 * comes out more than 1% above the amount on screen isn't sent, so 1% is the room that paying needs.
 */
export function canPay(need: Need, has: bigint): boolean {
  return need.winners > 0 && has >= need.prizes + need.prizes / 100n + FEE_ROOM;
}

/** What is missing, rounded up to a whole XLM so that a sponsor sends a plain number. */
export function shortfall(need: bigint, has: bigint): bigint {
  const missing = need - has;
  return missing <= 0n ? 0n : ((missing + STROOPS_PER_XLM - 1n) / STROOPS_PER_XLM) * STROOPS_PER_XLM;
}

/** A payment request any Stellar wallet that knows SEP-7 can open: https://stellar.org/protocol/sep-7 */
export function payLink(destination: string, stroops: bigint, message: string): string {
  const fraction = (stroops % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  const fields = { destination, amount: `${stroops / STROOPS_PER_XLM}${fraction ? `.${fraction}` : ""}`, msg: message.slice(0, 300), network_passphrase: deployment.networkPassphrase };
  return `web+stellar:pay?${Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** What a page saw of a balance since it opened. */
export interface Seen {
  balance: bigint | null;
  arrived: bigint;
}
export const NOTHING_SEEN: Seen = { balance: null, arrived: 0n };

/** Add up what came in. The first look is no arrival, and an unreadable balance says nothing. */
export function watchBalance(seen: Seen, balance: bigint | null): Seen {
  if (balance === null || balance === seen.balance) return seen;
  const came = seen.balance !== null && balance > seen.balance ? balance - seen.balance : 0n;
  return { balance, arrived: seen.arrived + came };
}
