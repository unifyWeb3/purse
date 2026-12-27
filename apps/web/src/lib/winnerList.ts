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

export type ParsedList = { ok: true; winners: WinnerInput[]; claims: number } | { ok: false; error: string };

const HEADERS: Record<"label" | "usd" | "address", readonly string[]> = {
  label: ["label", "winner", "name", "team", "nickname", "project"],
  usd: ["usd", "amount", "prize", "amount usd", "usd amount", "prize usd"],
  address: ["address", "wallet", "stellar address", "wallet address", "destination"],
};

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
  const head = rows[0].map((c) => c.toLowerCase().replace(/[_\s]+/g, " "));
  const find = (names: readonly string[]) => head.findIndex((c) => names.includes(c));
  const named = { label: find(HEADERS.label), usd: find(HEADERS.usd), address: find(HEADERS.address) };
  let width = 3;
  let offset = 1;
  if (named.usd >= 0 || (named.label >= 0 && named.address >= 0)) {
    if (named.label < 0 || named.usd < 0) return { ok: false, error: "The first line needs the columns label, usd and address." };
    columns = named;
    width = head.length;
    offset = 2;
    rows.shift();
  }
  if (rows.length === 0) return { ok: false, error: "There is a heading line but no winners under it." };
  if (rows.length > MAX_WINNERS) return { ok: false, error: `This list has ${rows.length} winners. A run holds at most ${MAX_WINNERS}, so split it into more runs.` };

  const winners: WinnerInput[] = [];
  for (const [i, cells] of rows.entries()) {
    if (cells.slice(width).some((c) => c !== "")) {
      return { ok: false, error: `Winner ${i + 1} (line ${i + offset}) has too many columns. If an amount has a comma, write 1250.00 or put it in quotes.` };
    }
    const cell = (at: number) => (at < 0 ? "" : (cells[at] ?? ""));
    const address = cell(columns.address);
    winners.push({ label: cell(columns.label), usd: cell(columns.usd), address, mode: address === "" ? "claim" : "address" });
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
      else if (/^S[A-Z2-7]{55}$/.test(value)) out.address = "This is a secret key, not an address. Remove it and don't share it with anyone";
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
