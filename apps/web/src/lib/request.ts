import { parseAddressInput } from "./address";
import { absoluteAppUrl } from "./claimLinks";
import { parseUsdToCents } from "./format";

/**
 * A request to be paid: a link that opens the organizer's list with one winner filled in. It asks, and
 * proves nothing: anyone can make one, so the organizer still checks and signs. The details are in the
 * part after #, which browsers don't send to a server.
 */
export interface PrizeRequest {
  label: string;
  /** As typed, for example "50.00". */
  usd: string;
  address: string;
  note: string;
}

export const MAX_LABEL = 60;
export const MAX_NOTE = 140;

/** What is wrong with a request, by field. Empty when it can be sent. */
export function requestProblems(r: PrizeRequest): Partial<Record<keyof PrizeRequest, string>> {
  const problems: Partial<Record<keyof PrizeRequest, string>> = {};
  if (!r.label.trim()) problems.label = "Say who the prize is for";
  else if (r.label.trim().length > MAX_LABEL) problems.label = `Use at most ${MAX_LABEL} characters`;
  const usd = parseUsdToCents(r.usd);
  if (!usd.ok) problems.usd = "Enter dollars, for example 50 or 50.00";
  if (!parseAddressInput(r.address).ok) problems.address = "Enter a Stellar address that starts with G or M";
  if (r.note.trim().length > MAX_NOTE) problems.note = `Use at most ${MAX_NOTE} characters`;
  return problems;
}

export function buildRequestLink(r: PrizeRequest): string {
  const fields = new URLSearchParams({ for: r.label.trim(), usd: r.usd.trim(), to: r.address.trim() });
  if (r.note.trim()) fields.set("note", r.note.trim());
  return absoluteAppUrl(`/new#${fields.toString()}`);
}

/**
 * Read a request from the part after #. A field that isn't right is left out and named, never repaired.
 * Null when the fragment isn't a request at all.
 */
export function parseRequest(fragment: string): { request: PrizeRequest; left: string[] } | null {
  const fields = new URLSearchParams(fragment.replace(/^#/, ""));
  if (!fields.has("to") || !fields.has("usd")) return null;
  // Control characters could make one line look like several.
  const text = (name: string) => (fields.get(name) ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  const request: PrizeRequest = { label: text("for"), usd: text("usd"), address: text("to"), note: text("note") };
  const problems = requestProblems(request);
  const names = { label: "the name", usd: "the amount", address: "the address", note: "the note" };
  const wrong = Object.keys(problems) as (keyof PrizeRequest)[];
  for (const field of wrong) request[field] = "";
  return { request, left: wrong.map((field) => names[field]) };
}

/** Requests made in this browser, so its owner can see them arrive. They hold nothing secret. */
export interface SentRequest {
  label: string;
  cents: number;
  address: string;
  note: string;
  /** Unix seconds. */
  at: number;
}

const KEY = "purse.requests.v1";
const KEPT = 20;

export function sentRequests(): SentRequest[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Partial<SentRequest>[];
    return list.filter((r): r is SentRequest => typeof r?.label === "string" && Number.isSafeInteger(r.cents) && typeof r.address === "string" && typeof r.note === "string" && Number.isFinite(r.at));
  } catch {
    return [];
  }
}

export function rememberRequest(r: SentRequest): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([r, ...sentRequests()].slice(0, KEPT)));
  } catch {
    // Storage is off: the link still works, this browser just doesn't list it.
  }
}

export function forgetRequest(at: number): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sentRequests().filter((r) => r.at !== at)));
  } catch {
    // Nothing was stored, so there is nothing to forget.
  }
}

/**
 * Which requests have been paid: each is matched with one later prize of the same dollars to the same
 * address. `prizes` are the prizes that address received, newest first.
 */
export function matchRequests<P extends { at: number; cents: bigint | null }>(requests: SentRequest[], prizes: P[]): { request: SentRequest; paid: P | null }[] {
  const free = [...prizes].sort((a, b) => a.at - b.at);
  const oldestFirst = [...requests].sort((a, b) => a.at - b.at);
  const found = new Map<SentRequest, P | null>();
  for (const request of oldestFirst) {
    // The network's clock and this one may differ a little.
    const i = free.findIndex((p) => p.cents === BigInt(request.cents) && p.at >= request.at - 60);
    found.set(request, i < 0 ? null : free.splice(i, 1)[0]);
  }
  return requests.map((request) => ({ request, paid: found.get(request) ?? null }));
}
