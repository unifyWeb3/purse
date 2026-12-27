import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Keypair } from "@stellar/stellar-sdk";
import { parseWinnerList } from "../lib/winnerList";
import { Preview } from "./ImportWinners";

const G = Keypair.random().publicKey();
const none = () => {};

/** The preview as text, one line per winner. */
function preview(list: string) {
  const parsed = parseWinnerList(list);
  if (!parsed.ok) throw new Error(parsed.error);
  const html = renderToStaticMarkup(<Preview list={parsed} error={null} onBack={none} onCancel={none} onConfirm={none} />);
  const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&ldquo;|&rdquo;|“|”/g, "'").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
  return { all: text(html), rows: [...html.matchAll(/<tr>(?!<th)(.*?)<\/tr>/g)].map((m) => text(m[1])) };
}

describe("the import preview", () => {
  it("shows every winner with the amount and the destination Purse read", () => {
    const { all, rows } = preview(`label,usd,address\nTeam A,"1,250.00",${G}\nTeam B,250,`);
    expect(rows).toEqual([`Team A $1,250.00 ${G.slice(0, 6)}…${G.slice(-6)} Complete`, "Team B $250.00 claim link Claim link"]);
    expect(all).toMatch(/2 winners · \$1,500\.00 in US dollars · 1 claim link/);
    expect(all).toContain("Add these 2 winners");
  });

  it("shows what is wrong, and counts only real amounts", () => {
    const { all, rows } = preview(`label,usd,address\nTeam A,12;50,${G}\nTeam B,10,GABC\nTeam C,5,${G}`);
    expect(rows[0]).toMatch(/'12;50' .* To fix Enter an amount like 125.00/);
    expect(rows[1]).toMatch(/To fix This address has a mistake/);
    expect(rows[2]).toMatch(/Look again Same address as winner 1/);
    expect(all).toMatch(/\$15\.00 plus 1 amount that can't be read · 2 to fix after adding/);
  });
});
