import type { Ballot } from "@purse/client/clasp";
import { parseAddressInput } from "./address";
import { CODE_ENTRIES } from "./ballotSecrets";
import { parseUsdToCents } from "./format";
import type { JudgeIdentity } from "./judgeCode";
import { lockBlocker, type LockFacts, type LockProblem } from "./lockForm";
import { MAX_LIST_BYTES, SECRET_KEY, readCells, winnerErrors } from "./winnerList";

/** The limits of a sealed judging (contracts/clasp/src/lib.rs). The contract takes 16 entries; a judge code has keys for 8. */
export const MAX_ENTRIES = CODE_ENTRIES;
export const MIN_SECRET_JUDGES = 3;
export const TOP_SCORE = 10;
const MIN_PRIZE_CENTS = 16n;
const MAX_ENTRY_NAME_BYTES = 60;

export type EntryList = { ok: true; entries: Ballot["entries"] } | { ok: false; errors: string[] };

const HEADINGS = { name: /^(name|label|entry|team|project)$/, address: /^((stellar |wallet )?address|(stellar )?wallet|public key)$/ };
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const ADDRESS_LIKE = /^[GMC][A-Z0-9]{25,}$/i;

/**
 * Reads the entries of a judging, `name,address`, under that heading. Nothing is dropped or guessed:
 * every line that can't be used is named with its reason, and then none are used.
 */
export function parseEntryList(input: string): EntryList {
  const stop = (...errors: string[]): EntryList => ({ ok: false, errors });
  if (input.length > MAX_LIST_BYTES) return stop(`That is too large. A judging has at most ${MAX_ENTRIES} entries.`);
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = text.split("\n").find((l) => l.trim() !== "");
  if (!first) return stop("Paste your entries first.");
  const delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const cells = readCells(text, delimiter);
  if (!cells) return stop('A quote mark (") is opened but never closed. Close it and try again.');
  // Spacer columns, empty from top to bottom, say nothing.
  const [headings, ...rows] = cells.map((r) => r.filter((_, i) => cells.some((x) => (x[i] ?? "") !== "")));
  const at = { name: headings.findIndex((h) => HEADINGS.name.test(h.toLowerCase())), address: headings.findIndex((h) => HEADINGS.address.test(h.toLowerCase())) };
  if (headings.length !== 2 || at.name < 0 || at.address < 0) return stop(`The first line must be the heading: name,address. Yours is "${headings.join(", ").slice(0, 60)}".`);
  if (rows.length === 0) return stop("There is a heading line but no entries under it.");
  if (rows.length > MAX_ENTRIES) return stop(`A judging has at most ${MAX_ENTRIES} entries. This list has ${rows.length}.`);
  if (rows.some((r) => r.some((c) => c.search(SECRET_KEY) >= 0))) return stop("This list has a secret key in it. Take it out and don't share it: whoever has it controls that wallet.");

  const errors: string[] = [];
  const entries: Ballot["entries"] = [];
  const names = new Map<string, number>();
  const addresses = new Map<string, number>();
  rows.forEach((row, i) => {
    const place = `Entry ${i + 1}`;
    const [name, address] = [row[at.name] ?? "", row[at.address] ?? ""];
    if (row.length > 2) return errors.push(`${place} has more than two columns. If a name has a comma, put it in quotes.`);
    if (row.some((c) => c.includes("\n"))) return errors.push(`${place} runs over more than one line. Look for a stray quote mark (") and remove it.`);
    const parsed = parseAddressInput(address);
    const nameProblem =
      name === "" ? `${place} has no name.`
      : HIDDEN.test(name) ? `${place} has hidden characters in its name. Type the name again.`
      : ADDRESS_LIKE.test(name) ? `${place} has an address in the name column.`
      : new TextEncoder().encode(name).length > MAX_ENTRY_NAME_BYTES ? `${place}: the name is longer than ${MAX_ENTRY_NAME_BYTES} bytes. An accent or an emoji takes more than one.`
      : null;
    if (nameProblem) errors.push(nameProblem);
    if (address === "") return errors.push(`${place} has no address. Every entry needs one that starts with G or M.`);
    if (!parsed.ok) return errors.push(`${place}: ${winnerErrors({ label: name, usd: "1", mode: "address", address }).address}.`);
    const key = name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
    const sameName = name === "" ? undefined : names.get(key);
    const sameAddress = addresses.get(address);
    if (sameName) errors.push(`${place} has the same name as entry ${sameName}.`);
    if (sameAddress) errors.push(`${place} has the same address as entry ${sameAddress}.`);
    names.set(key, i + 1);
    addresses.set(address, i + 1);
    entries.push({ label: name, destination: parsed.destination });
  });
  return errors.length > 0 ? stop(...errors) : { ok: true, entries };
}

export type Prizes = { ok: true; prizes: bigint[]; total: bigint } | { ok: false; error: string };

/** One dollar amount on each line, first place first. `entries` is null while the list of entries isn't right yet. */
export function parsePrizes(text: string, entries: number | null): Prizes {
  const no = (error: string): Prizes => ({ ok: false, error });
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return no("Enter at least one prize, in US dollars");
  const prizes: bigint[] = [];
  for (const [i, line] of lines.entries()) {
    const usd = parseUsdToCents(line);
    if (!usd.ok) return no(`Prize ${i + 1}: ${usd.error}`);
    if (usd.cents < MIN_PRIZE_CENTS) return no(`Prize ${i + 1} must be at least $0.16`);
    if (i > 0 && usd.cents > prizes[i - 1]) return no(`Prize ${i + 1} is more than prize ${i}. Put the biggest first`);
    prizes.push(usd.cents);
  }
  if (entries !== null && prizes.length > entries) return no(`There are ${prizes.length} prizes and only ${entries} ${entries === 1 ? "entry" : "entries"}`);
  return { ok: true, prizes, total: prizes.reduce((a, b) => a + b, 0n) };
}

/** Why these judges can't score in secret, or null. */
export function judgesProblem(judges: JudgeIdentity[]): string | null {
  const old = judges.filter((j) => !j.ballot).map((j) => j.name);
  if (old.length > 0) {
    const names = old.length === 1 ? old[0] : `${old.slice(0, -1).join(", ")} and ${old[old.length - 1]}`;
    return `The code from ${names} is too old to score in secret. Remove it and paste a new one`;
  }
  return judges.length < MIN_SECRET_JUDGES ? `Add at least ${MIN_SECRET_JUDGES} judges` : null;
}

/** What the organizer picked, if it still fits; otherwise all judges but one. Never below 2: one sheet alone is no secret. */
export function fewestSheets(choice: number | null, judges: number): number {
  return choice !== null && choice >= 2 && choice <= judges ? choice : Math.max(2, judges - 1);
}

export interface SealedFacts extends Omit<LockFacts, "cents" | "judges"> {
  entries: EntryList;
  prizes: Prizes;
  judges: JudgeIdentity[];
  addresses: "checking" | "blocked" | "ready";
}

/** Why the Lock button of a secret judging can't be pressed yet, in words, or null. */
export function sealedBlocker(f: SealedFacts): string | null {
  const facts: LockFacts = { ...f, cents: f.prizes.ok ? f.prizes.total : null, judges: f.judges.length };
  // What comes first in both forms: a lock on its way, and the name.
  if (f.working || f.maybeLocked || f.unknown || f.nameProblem) return lockBlocker(facts);
  if (!f.entries.ok) return "Fix the list of entries first";
  if (!f.prizes.ok) return f.prizes.error;
  const judges = judgesProblem(f.judges);
  if (judges) return judges;
  if (f.addresses === "checking") return "Checking the addresses…";
  if (f.addresses === "blocked") return "Some addresses can't be paid. Fix them in the list first";
  return lockBlocker(facts);
}

/** The network gives no reason when it refuses a lock, and a judge code used twice is one likely cause. */
export function sealedLockProblem(end: LockProblem): LockProblem {
  return end.kind === "not-sent" && end.message.startsWith("Something went wrong")
    ? { ...end, message: `${end.message} A judge code works for one lock only: if one was used before, ask that judge for a new one.` }
    : end;
}
