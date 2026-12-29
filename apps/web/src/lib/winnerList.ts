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
/** Words of a title line such as "Payout in XLM", which must never become a winner. */
const TITLE = /\b(xlm|usdc|usdt|eur|gbp|ngn|payouts?|payments?|prizes?|winners|amounts?|currency)\b/i;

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
type Column = keyof typeof HEADINGS;
const COLUMNS = ["label", "usd", "address"] as const;
const AMOUNT_LIKE = /\b(amounts?|prizes?|rewards?|awards?|payouts?|value|price|xlm|usdc|usdt|eur|gbp|ngn)\b|[$\u20a0-\u20bf\u00a3\u00a5]/i;
const HEADING_LIKE: Record<"label" | "address", RegExp> = {
  label: /\b(name|label|winner|team|project|nickname|participant|recipient)\b/i,
  address: /\b(address|wallet|public key|account|destination)\b/i,
};
const quote = (names: string[]) => names.map((n) => (n ? `"${n}"` : "the one without a heading")).join(", ");
const plain = (heading: string) => heading.toLowerCase().replace(/[_\s]+/g, " ").trim();
const kindOf = (heading: string): Column | undefined => COLUMNS.find((k) => HEADINGS[k].test(plain(heading)));

/** Everything that has to change in a heading line, in one go. Null when it is right. */
function headingProblem(headings: string[], rows: string[][]): string | null {
  const kinds = headings.map(kindOf);
  let unknown = headings.flatMap((h, i) => (kinds[i] === undefined ? [{ name: h, holdsAddresses: rows.some((r) => ADDRESS_LIKE.test(r[i] ?? "")) }] : []));
  const steps: string[] = [];
  /** Columns that may be the missing `k` under another name. Taken out of the ones to delete. */
  const candidates = (k: Column, fits: (c: { name: string; holdsAddresses: boolean }) => boolean) => {
    const found = kinds.includes(k) ? [] : unknown.filter(fits).map((c) => c.name);
    unknown = unknown.filter((c) => !found.includes(c.name));
    return found;
  };
  const address = candidates("address", (c) => c.holdsAddresses || (HEADING_LIKE.address.test(plain(c.name)) && !/mail/i.test(c.name)));
  const amounts = candidates("usd", (c) => AMOUNT_LIKE.test(c.name) && !HEADING_LIKE.address.test(plain(c.name)));
  const labels = candidates("label", (c) => HEADING_LIKE.label.test(plain(c.name)));
  const rename = (from: string[], to: Column) => (from.length === 1 ? `Rename ${quote(from)} to ${to}` : `Rename the right one of ${quote(from)} to ${to} and delete the rest`);
  if (labels.length > 0) steps.push(`${rename(labels, "label")}. Labels are public, so use nicknames.`);
  if (amounts.length > 0) steps.push(`${rename(amounts, "usd")}, but only if the amounts are in US dollars. If they are in XLM or anything else, convert them first.`);
  if (address.length > 0) steps.push(`${rename(address, "address")}.`);
  // An address column by name may be empty while the addresses sit in another one.
  const misplaced = unknown.filter((c) => c.holdsAddresses).map((c) => c.name);
  if (misplaced.length > 0) {
    unknown = unknown.filter((c) => !c.holdsAddresses);
    steps.push(`There are Stellar addresses in ${quote(misplaced)}. Keep only the column with the winners' addresses and name it address.`);
  }
  if (unknown.length > 0) steps.push(`Delete these columns: ${quote(unknown.map((c) => c.name))}. First make sure none of them says the amounts are in another currency.`);
  for (const k of COLUMNS) {
    const same = headings.filter((_, i) => kinds[i] === k);
    if (same.length > 1) steps.push(`Keep only one ${k} column: ${quote(same)} all count as ${k}.`);
  }
  if (!kinds.includes("label") && labels.length === 0) steps.push("Add a label column.");
  if (!kinds.includes("usd") && amounts.length === 0) steps.push("Add a usd column with the amounts in US dollars.");
  if (!kinds.includes("address") && address.length === 0) steps.push("Add an address column. Leave it empty for winners without a wallet.");
  return steps.length > 0 ? `The list needs exactly three columns: label, usd and address. ${steps.join(" ")}` : null;
}

/** Split quoted or plain delimited text into rows of trimmed cells. Blank lines are dropped. */
export function readCells(text: string, delimiter: string): string[][] | null {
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
 * Read a winner list pasted from a spreadsheet or taken from a CSV file. The first line must
 * be the heading: label, usd and address. A blank address means the winner has no wallet and
 * gets a claim link.
 *
 * Nothing is dropped or guessed. A list that doesn't fit stops the import, with the reason; a
 * line with a wrong amount or address is imported as typed, so its row shows the error.
 */
export function parseWinnerList(input: string): ParsedList {
  const stop = (error: string): ParsedList => ({ ok: false, error });
  if (input.length > MAX_LIST_BYTES) return stop("That file is too large. A list holds at most 50 winners.");
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = text.split("\n").find((l) => l.trim() !== "");
  if (!first) return stop("Paste your list first.");
  const delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const cells = readCells(text, delimiter);
  if (!cells) return stop('A quote mark (") is opened but never closed. Close it and try again.');
  // Spacer columns, empty from top to bottom, say nothing about the money.
  const rows = cells.map((r) => r.filter((_, i) => cells.some((x) => (x[i] ?? "") !== "")));
  if (rows.length === 0) return stop("Paste your list first.");

  // The heading is what says the amounts are dollars, so a list without one is refused, even
  // when its first line would pass for a winner: "Payout in XLM,2026" is a title.
  const headings = rows[0];
  const kinds = headings.map(kindOf);
  const looksLikeData = headings.some((c) => ADDRESS_LIKE.test(c) || parseUsdToCents(c).ok);
  // Not our names, but plainly a heading: say what to rename. One such word alone is a title.
  const nearly = headings.filter((h) => HEADING_LIKE.label.test(plain(h)) || HEADING_LIKE.address.test(plain(h)) || AMOUNT_LIKE.test(h)).length >= 2;
  if (looksLikeData || !(kinds.some(Boolean) || nearly)) {
    return stop(`The first line must be the heading: label,usd,address. Yours is "${headings.join(", ").slice(0, 60)}". If that is a title, delete it. If it is a winner, put the heading above it. The amounts must be in US dollars.`);
  }
  const width = Math.max(...rows.map((r) => r.length));
  const problem = headingProblem([...headings, ...Array<string>(width - headings.length).fill("")], rows.slice(1));
  // One row that is too long is usually an amount with a comma, not a missing heading.
  const long = kinds.every(Boolean) && headings.length === 3 ? rows.findIndex((r) => r.length > 3 && r.slice(3).some((c) => c !== "")) : -1;
  if (long > 0) return stop(`Winner ${long} has more than three columns. If an amount has a comma, write 1250.00 or put it in quotes.`);
  if (problem) return stop(problem);
  const columns = { label: kinds.indexOf("label"), usd: kinds.indexOf("usd"), address: kinds.indexOf("address") };
  rows.shift();
  if (rows.length === 0) return stop("There is a heading line but no winners under it.");
  if (rows.length > MAX_WINNERS) return stop(`This list has ${rows.length} winners. A run holds at most ${MAX_WINNERS}, so split it into more runs.`);

  const winners: WinnerInput[] = [];
  for (const [i, row] of rows.entries()) {
    const place = `Winner ${i + 1}`;
    if (row.some((c) => c.search(SECRET_KEY) >= 0)) {
      return stop(`${place} has a secret key in it. Take it out of your list and don't share it: whoever has it controls that wallet.`);
    }
    const [label, usd, address] = [row[columns.label] ?? "", row[columns.usd] ?? "", row[columns.address] ?? ""];
    // A quoted cell may hold a comma, never a new line: that is a stray quote eating winners.
    if (row.some((c) => c.includes("\n"))) return stop(`${place} runs over more than one line. Look for a stray quote mark (") near "${label.split("\n")[0].slice(0, 30)}" and remove it.`);
    if (ADDRESS_LIKE.test(label)) return stop(`${place} has an address in the label column.`);
    // Team A,1,250 is one thousand two hundred and fifty split in two, not one dollar.
    if (/^[$\d.,\s]+$/.test(address)) return stop(`${place} has a number in the address column. If an amount has a comma, write 1250.00 or put it in quotes.`);
    // Words or another currency's sign where the amount goes: "50 XLM", or a second heading.
    // Marking the row would invite someone to strip the word and pay 50 dollars.
    if (/[^\d\s$.,;:'()+-]/.test(usd)) return stop(`${place} has "${usd}" where the amount goes. Every amount must be only a number, in US dollars: convert it first if it is in anything else. If a second list starts there, add one list at a time.`);
    if (address === "") {
      const byHand = "If that line says the amounts are not in US dollars, convert them first. Then remove it and check the list again. If it is a winner, change the label or add them by hand.";
      if (usd === "") return stop(`${place}, "${label}", has no amount and no address. ${byHand}`);
      if (label === "" || TOTAL.test(label)) return stop(`${place} looks like a total, not a winner. ${byHand}`);
      if (TITLE.test(label)) return stop(`${place}, "${label}", looks like a title, not a winner. ${byHand}`);
      if (/^(19|20)\d\d$/.test(usd)) return stop(`${place}, "${label}": ${usd} looks like a year. If it is a title, make sure all amounts are in US dollars and remove the line. If the prize is ${usd} dollars, write ${usd}.00.`);
    }
    winners.push({ label, usd, address, mode: address === "" ? "claim" : "address" });
  }
  return { ok: true, winners, claims: winners.filter((w) => w.mode === "claim").length };
}

/** What must be fixed before a winner can be saved. */
export function winnerErrors(w: WinnerInput): WinnerIssues {
  const out: WinnerIssues = {};
  const label = w.label.trim();
  if (!label) out.label = "Add a name or a label";
  else if (label.length > MAX_LABEL) out.label = `Use at most ${MAX_LABEL} characters`;
  const usd = parseUsdToCents(w.usd);
  if (!usd.ok) out.usd = usd.error;
  if (w.mode === "address") {
    const value = w.address.trim();
    const parsed = parseAddressInput(value);
    if (!parsed.ok) {
      if (value === "") out.address = "Add an address, or choose a claim link";
      else if (value.search(SECRET_KEY) >= 0) out.address = "This is a secret key, not an address. Remove it and don't share it with anyone";
      else if (/^(C[A-Z2-7]{55}|W[A-Z2-7]{68})$/.test(value)) out.address = "This is a contract address. Ask for one that starts with G or M";
      else if (/^[GM]/.test(value)) out.address = "This address has a mistake in it. Copy it again in full";
      else if (parseAddressInput(value.toUpperCase()).ok) out.address = "Stellar addresses are in capital letters. Copy it again as it was given";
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

/** Why Save can't start, or null. A list that is only previewed isn't in the run yet. */
export function saveBlocker(importing: boolean, toFix: number): "importing" | "to-fix" | null {
  return importing ? "importing" : toFix > 0 ? "to-fix" : null;
}
