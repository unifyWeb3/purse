import { absoluteAppUrl } from "./claimLinks";
import { MAX_LIST_BYTES } from "./winnerList";

/**
 * A whole winner list in a link, for tools that prepare one (server/mcp.ts). It opens as the spreadsheet
 * import's preview, so it goes through the same checks as a pasted list and nothing is added until the
 * organizer says so. The list is in the part after #, which browsers don't send to a server.
 */
export interface PreparedWinner {
  label: string;
  usd: string;
  /** Empty for a claim link. */
  address: string;
}

const cell = (text: string) => (/[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

export const listText = (winners: PreparedWinner[]): string => ["label,usd,address", ...winners.map((w) => [w.label, w.usd, w.address].map(cell).join(","))].join("\n");

export function buildPrefillLink(name: string, winners: PreparedWinner[]): string {
  return absoluteAppUrl(`/new#${new URLSearchParams({ run: name, list: listText(winners) }).toString()}`);
}

export function parsePrefill(fragment: string): { name: string; list: string } | null {
  const fields = new URLSearchParams(fragment.replace(/^#/, ""));
  const list = fields.get("list");
  if (!list || list.length > MAX_LIST_BYTES) return null;
  return { name: (fields.get("run") ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 100), list };
}
