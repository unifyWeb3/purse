import { parseAddressInput } from "./address";
import { parseUsdToCents } from "./format";
import { isMemoRequiredAddress } from "./memoList";

/** Winners one run may hold in the app, and characters in a label (labels are stored on-chain). */
export const MAX_WINNERS = 50;
export const MAX_LABEL = 60;
export const MAX_LIST_BYTES = 64 * 1024;
export const LIST_TEMPLATE = "label,usd,address\nTeam Baobab,400.00,G...\nTeam Harmattan,250.00,\n";

export interface WinnerInput {
  label: string;
  usd: string;
  mode: "address" | "claim";
  address: string;
}

export interface WinnerIssues {
  label?: string;
  usd?: string;
  address?: string;
}

export type ParsedList =
  /** `claims` winners have no address and get a claim link. */
  { ok: true; winners: WinnerInput[]; claims: number } | { ok: false; error: string };

/** A Stellar secret key as a word of its own; a long M address can contain the same letters. */
export const SECRET_KEY = /\bS[A-Z2-7]{55}\b/g;
/** Long enough to be an address someone meant, even one that is cut short or in lower case. */
const ADDRESS_LIKE = /^[GMC][A-Z0-9]{25,}$/i;
const TOTAL = /\b(sub)?totals?\b|^(sum|overall)\b/i;

/**
 * The only headings a list may have, in any order. This is strict on purpose: money goes out
 * on what a column means, so Purse doesn't guess. A column it doesn't know might say that the
 * amounts are in another currency, so it stops the import instead of being left out.
 */
const HEADINGS: Record<"label" | "usd" | "address", RegExp> = {
  label: /^(label|winner|name|team|project|(winner|team|project) name)$/,
  usd: /^(usd|us dollars|(amount|prize) (in )?(usd|us dollars)|(amount|prize) \((in )?(usd|us dollars)\)|usd (amount|prize))$/,
  address: /^((stellar |wallet )?address|(stellar )?wallet|public key)$/,
};
const FORMAT = "Use the columns label, usd and address, and no others.";

/** Split quoted or plain delimited text into rows of trimmed cells. Blank lines are dropped. */
function readCells(text: string, delimiter: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") endRow();
    else cell += ch;
  }
  endRow();
  return quoted ? null : rows;
}

/**
 * Read a winner list pasted from a spreadsheet or taken from a CSV file: label, amount in US
 * dollars, address. A blank address means the winner has no wallet and gets a claim link.
 *
 * Nothing is dropped or guessed. A list that doesn't fit stops the import, with the reason; a
 * line with a wrong amount or address is imported as typed, so its row shows the error.
 */
export function parseWinnerList(input: string): ParsedList {
  const stop = (error: string): ParsedList => ({ ok: false, error });
  if (input.length > MAX_LIST_BYTES) return stop("That file is too large. A list holds at most 50 winners.");
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = text.split("\n").find((l) => l.trim() !== "");
  if (!first) return stop("Paste at least one winner.");
  const delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  let rows = readCells(text, delimiter);
  if (!rows) return stop('A quote mark (") is opened but never closed. Close it and try again.');
  if (rows.length === 0) return stop("Paste at least one winner.");

  // The first line is the heading, or else a winner. Anything else (a title, a heading in
  // another language, amounts in another currency) means this list isn't understood.
  let columns = { label: 0, usd: 1, address: 2 };
  let offset = 1;
  if (!parseUsdToCents(rows[0][1] ?? "").ok) {
    // Spacer columns, empty from top to bottom, say nothing about the money.
    const used = rows;
    rows = rows.map((r) => r.filter((_, i) => used.some((x) => (x[i] ?? "") !== "")));
  }
  const head = rows[0].map((c) => c.toLowerCase().replace(/[_\s]+/g, " ").trim());
  const kinds = head.map((h) => (Object.keys(HEADINGS) as (keyof typeof HEADINGS)[]).find((k) => HEADINGS[k].test(h)));
  if (kinds.some(Boolean) && !parseUsdToCents(rows[0][1] ?? "").ok) {
    const unknown = rows[0].filter((h, i) => kinds[i] === undefined && (h !== "" || rows.some((r) => (r[i] ?? "") !== "")));
    if (unknown.length > 0) return stop(`Purse doesn't know the column ${unknown.map((h) => (h ? `"${h}"` : "without a heading")).join(", ")}. ${FORMAT} Amounts must be in US dollars, not XLM or another currency.`);
    for (const k of ["label", "usd", "address"] as const) {
      const times = kinds.filter((x) => x === k).length;
      if (times > 1) return stop(`More than one column could be the ${k}. ${FORMAT}`);
      if (times === 0) return stop(`The list has no ${k} column. ${FORMAT}${k === "address" ? " Leave the address empty for winners without a wallet." : ""}`);
    }
    columns = { label: kinds.indexOf("label"), usd: kinds.indexOf("usd"), address: kinds.indexOf("address") };
    offset = 2;
    rows.shift();
  } else if (!parseUsdToCents(rows[0][1] ?? "").ok) {
    return stop(`The first line isn't a winner: "${(rows[0][1] ?? "") || rows[0][0]}" is not an amount in US dollars. ${FORMAT}`);
  }
  if (rows.length === 0) return stop("There is a heading line but no winners under it.");
  if (rows.length > MAX_WINNERS) return stop(`This list has ${rows.length} winners. A run holds at most ${MAX_WINNERS}, so split it into more runs.`);

  const winners: WinnerInput[] = [];
  for (const [i, cells] of rows.entries()) {
    const place = `Winner ${i + 1} (line ${i + offset})`;
    if (cells.some((c) => c.search(SECRET_KEY) >= 0)) {
      return stop(`${place} has a secret key in it. Take it out of your list and don't share it: whoever has it controls that wallet.`);
    }
    if (cells.slice(3).some((c) => c !== "")) {
      return stop(`${place} has more than three columns. If an amount has a comma, write 1250.00 or put it in quotes. ${FORMAT}`);
    }
    const [label, usd, address] = [cells[columns.label] ?? "", cells[columns.usd] ?? "", cells[columns.address] ?? ""];
    if (ADDRESS_LIKE.test(label)) return stop(`${place} has an address where the label goes. The order is label, usd, address.`);
    // Team A,1,250 is one thousand two hundred and fifty split in two, not one dollar.
    if (/^[$\d.,\s]+$/.test(address)) return stop(`${place} has a number where the address goes. If an amount has a comma, write 1250.00 or put it in quotes.`);
    if (address === "" && (label === "" || TOTAL.test(label))) {
      return stop(`${place} looks like a total, not a winner. Remove that line and add the list again. If it is a winner, add them by hand.`);
    }
    winners.push({ label, usd, address, mode: address === "" ? "claim" : "address" });
  }
  return { ok: true, winners, claims: winners.filter((w) => w.mode === "claim").length };
}

/** What must be fixed before a winner can be saved. */
export function winnerErrors(w: WinnerInput): WinnerIssues {
  const out: WinnerIssues = {};
  const label = w.label.trim();
  if (!label) out.label = "Add a label";
  else if (label.length > MAX_LABEL) out.label = `Use at most ${MAX_LABEL} characters`;
  const usd = parseUsdToCents(w.usd);
  if (!usd.ok) out.usd = usd.error;
  if (w.mode === "address") {
    const value = w.address.trim();
    const parsed = parseAddressInput(value);
    if (!parsed.ok) {
      if (value === "") out.address = "Add an address, or choose 'no wallet yet'";
      else if (value.search(SECRET_KEY) >= 0) out.address = "This is a secret key, not an address. Remove it and don't share it with anyone";
      else if (/^C[A-Z2-7]{55}$/.test(value)) out.address = "This is a contract address. Ask for one that starts with G or M";
      else if (/^[GM]/.test(value)) out.address = "This address has a mistake in it. Copy it again in full";
      else out.address = parsed.error;
    }
  }
  return out;
}

/** What is allowed but worth a second look, by position in the list. */
export function winnerWarnings(winners: WinnerInput[]): WinnerIssues[] {
  const count = (values: string[]) => {
    const seen = new Map<string, number[]>();
    values.forEach((v, i) => v && seen.set(v, [...(seen.get(v) ?? []), i]));
    return seen;
  };
  const accounts = winners.map((w) => {
    const parsed = w.mode === "address" ? parseAddressInput(w.address) : null;
    return parsed?.ok ? parsed.destination : null;
  });
  const byAddress = count(accounts.map((d, i) => (d ? winners[i].address.trim() : "")));
  const byLabel = count(winners.map((w) => w.label.trim().toLowerCase()));
  const cents = winners.map((w) => {
    const usd = parseUsdToCents(w.usd);
    return usd.ok ? usd.cents : null;
  });
  const above = (i: number) => cents.slice(0, i).reduce<bigint>((a, c) => a + (c ?? 0n), 0n);
  return winners.map((w, i) => {
    const out: WinnerIssues = {};
    const others = (at: number[] | undefined) => (at ?? []).filter((j) => j !== i).map((j) => j + 1);
    const account = accounts[i];
    const twins = account ? others(byAddress.get(w.address.trim())) : [];
    if (account && isMemoRequiredAddress(account.address)) out.address = "An exchange address that needs a memo. It will be blocked, so ask for a personal wallet";
    else if (twins.length > 0) out.address = `Same address as winner ${twins.join(", ")}. Both prizes will be paid to it`;
    const names = w.label.trim() ? others(byLabel.get(w.label.trim().toLowerCase())) : [];
    if (names.length > 0) out.label = `Same label as winner ${names.join(", ")}`;
    if (w.mode === "claim" && i > 1 && cents[i] !== null && cents[i] === above(i)) out.usd = "The prizes above add up to exactly this. If it's a total, remove the row";
    return out;
  });
}

export const hasIssues = (issues: WinnerIssues | undefined): boolean => Boolean(issues && (issues.label || issues.usd || issues.address));
