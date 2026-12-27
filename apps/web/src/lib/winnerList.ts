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
  | {
      ok: true;
      winners: WinnerInput[];
      /** Winners without an address, who get a claim link. */
      claims: number;
      /** Headings of columns that were not used. */
      ignored: string[];
      /** The heading line has no address column at all. */
      noAddresses: boolean;
    }
  | { ok: false; error: string };

/** A Stellar secret key as a word of its own; a long M address can contain the same letters. */
export const SECRET_KEY = /\bS[A-Z2-7]{55}\b/g;
/** Long enough to be an address someone meant, even one that is cut short or in lower case. */
const ADDRESS_LIKE = /^[GMC][A-Z0-9]{25,}$/i;
const TOTAL = /\b(sub)?totals?\b|^(sum|overall)\b/i;

/** Headings, most exact first: the first pattern that fits exactly one column wins. */
const HEADERS: Record<"label" | "address", readonly RegExp[]> = {
  label: [/^label$/, /^(winner|team|project|nickname|name)$/, /\b(winner|team|project|nickname)\b/],
  address: [/^(stellar |wallet |xlm )?address$/, /^(stellar |xlm )?wallet$/, /\b(address|wallet|public key|destination|account)\b/],
};
const AMOUNT = /\b(amounts?|prizes?|rewards?|awards?|payouts?|money|value)\b/;
/** A heading made only of these means US dollars. Any other word could be another currency. */
const DOLLARS = /^(usd|us|\$|dollars?|in|the|amounts?|prizes?|rewards?|awards?|payouts?|money|value)$/;

const words = (heading: string) => heading.replace(/us\s?\$/g, "usd").replace(/\$/g, " $ ").split(/[^a-z0-9$\u00a2-\uffff]+/).filter(Boolean);
const meansDollars = (heading: string) => words(heading).length > 0 && words(heading).every((w) => DOLLARS.test(w)) && (AMOUNT.test(heading) || /\b(usd|dollars?)\b|\$/.test(heading));

function findColumn(head: string[], patterns: readonly RegExp[]): number {
  for (const p of patterns) {
    const at = head.flatMap((c, i) => (p.test(c) && !/mail/.test(c) ? [i] : []));
    if (at.length === 1) return at[0];
    if (at.length > 1) return -2; // more than one could be meant
  }
  return -1;
}

/** The dollar column. A heading that names another currency is never taken for one. */
function findDollars(head: string[]): number {
  const at = head.flatMap((c, i) => (meansDollars(c) ? [i] : []));
  const exact = at.filter((i) => /\b(usd|dollars?)\b|\$/.test(head[i]));
  const best = exact.length > 0 ? exact : at;
  return best.length === 1 ? best[0] : best.length > 1 ? -2 : -1;
}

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
 * Read a winner list pasted from a spreadsheet or taken from a CSV file: label, amount in
 * dollars, address. A blank address means the winner has no wallet and gets a claim link.
 *
 * Nothing is dropped or guessed. A line that doesn't fit stops the import and is named;
 * a line with a wrong amount or address is imported as typed, so its row shows the error.
 */
export function parseWinnerList(input: string): ParsedList {
  if (input.length > MAX_LIST_BYTES) return { ok: false, error: "That file is too large. A list holds at most 50 winners." };
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = text.split("\n").find((l) => l.trim() !== "");
  if (!first) return { ok: false, error: "Paste at least one winner." };
  const delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const rows = readCells(text, delimiter);
  if (!rows) return { ok: false, error: 'A quote mark (") is opened but never closed. Close it and try again.' };

  let columns = { label: 0, usd: 1, address: 2 };
  const head = rows[0].map((c) => c.toLowerCase().replace(/[_\s]+/g, " ").trim());
  const named = { label: findColumn(head, HEADERS.label), usd: findDollars(head), address: findColumn(head, HEADERS.address) };
  let width = 3;
  let offset = 1;
  let ignored: string[] = [];
  const otherMoney = rows[0].filter((_, i) => AMOUNT.test(head[i]) && !meansDollars(head[i]));
  const isHeading = !rows[0].some((c) => ADDRESS_LIKE.test(c) || parseUsdToCents(c).ok) && Object.values(named).filter((i) => i !== -1).length + otherMoney.length >= 2;
  if (isHeading) {
    const unclear = Object.entries(named).filter(([, i]) => i === -2).map(([k]) => k);
    if (unclear.length > 0) return { ok: false, error: `More than one column could be the ${unclear.join(" and the ")}. Rename the right ones to label, usd and address.` };
    if (named.usd === -1 && otherMoney.length > 0) {
      return { ok: false, error: `The column "${otherMoney[0]}" doesn't say US dollars. Prizes are set in dollars: convert the amounts if they are in anything else, then name the column usd.` };
    }
    if (named.label < 0 || named.usd < 0) return { ok: false, error: "The first line needs the columns label and usd, and address for winners who have a wallet." };
    columns = named;
    width = head.length;
    offset = 2;
    const headings = rows.shift() ?? [];
    ignored = headings.flatMap((h, i) => (Object.values(named).includes(i) ? [] : [h || `column ${i + 1}`]));
    for (const [i, h] of headings.entries()) {
      if (!Object.values(named).includes(i) && rows.some((r) => ADDRESS_LIKE.test(r[i] ?? ""))) {
        return { ok: false, error: `The column "${h || i + 1}" has Stellar addresses in it, but its heading doesn't say so. Rename it to address.` };
      }
    }
  }
  if (rows.length === 0) return { ok: false, error: "There is a heading line but no winners under it." };
  if (rows.length > MAX_WINNERS) return { ok: false, error: `This list has ${rows.length} winners. A run holds at most ${MAX_WINNERS}, so split it into more runs.` };

  const winners: WinnerInput[] = [];
  let sum = 0n;
  for (const [i, cells] of rows.entries()) {
    const place = `Winner ${i + 1} (line ${i + offset})`;
    if (cells.slice(width).some((c) => c !== "")) {
      return { ok: false, error: `${place} has too many columns. If an amount has a comma, write 1250.00 or put it in quotes.` };
    }
    const cell = (at: number) => (at < 0 ? "" : (cells[at] ?? ""));
    const address = cell(columns.address);
    if (cells.some((c) => c.search(SECRET_KEY) >= 0)) {
      return { ok: false, error: `${place} has a secret key in it. Take it out of your list and don't share it: whoever has it controls that wallet.` };
    }
    // Team A,1,250 is one thousand two hundred and fifty split in two, not one dollar.
    if (/^[\d.,]+$/.test(address)) return { ok: false, error: `${place} has a number where the address goes. If an amount has a comma, write 1250.00 or put it in quotes.` };
    // The same split can end up in a column that isn't used.
    if (delimiter === "," && /^\$?\d{1,3}$/.test(cell(columns.usd)) && /^\d{3}(\.\d+)?$/.test(cells[columns.usd + 1] ?? "") && columns.usd + 1 !== columns.label) {
      return { ok: false, error: `${place} has ${cell(columns.usd)} followed by ${cells[columns.usd + 1]}. If that is one amount, write ${cell(columns.usd).replace("$", "")}${cells[columns.usd + 1]}. If not, write the amount with cents, like ${cell(columns.usd).replace("$", "")}.00.` };
    }
    const label = cell(columns.label);
    const usd = parseUsdToCents(cell(columns.usd));
    if (address === "" && (TOTAL.test(label) || (label === "" && usd.ok && winners.length > 1 && usd.cents === sum))) {
      return { ok: false, error: `Line ${i + offset} looks like a total, not a winner. Remove it and add the list again. If it is a winner, add them by hand.` };
    }
    if (usd.ok) sum += usd.cents;
    winners.push({ label, usd: cell(columns.usd), address, mode: address === "" ? "claim" : "address" });
  }
  return { ok: true, winners, claims: winners.filter((w) => w.mode === "claim").length, ignored, noAddresses: isHeading && columns.address < 0 };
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
  return winners.map((w, i) => {
    const out: WinnerIssues = {};
    const others = (at: number[] | undefined) => (at ?? []).filter((j) => j !== i).map((j) => j + 1);
    const account = accounts[i];
    const twins = account ? others(byAddress.get(w.address.trim())) : [];
    if (account && isMemoRequiredAddress(account.address)) out.address = "An exchange address that needs a memo. It will be blocked, so ask for a personal wallet";
    else if (twins.length > 0) out.address = `Same address as winner ${twins.join(", ")}. Both prizes will be paid to it`;
    const names = w.label.trim() ? others(byLabel.get(w.label.trim().toLowerCase())) : [];
    if (names.length > 0) out.label = `Same label as winner ${names.join(", ")}`;
    return out;
  });
}

export const hasIssues = (issues: WinnerIssues | undefined): boolean => Boolean(issues && (issues.label || issues.usd || issues.address));
