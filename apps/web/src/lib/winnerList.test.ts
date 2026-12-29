import { describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";
import { LIST_TEMPLATE, MAX_WINNERS, SECRET_KEY, parseWinnerList, saveBlocker, winnerErrors, winnerWarnings, type WinnerInput } from "./winnerList";

const G = Keypair.random().publicKey();
const winners = (text: string) => {
  const list = parseWinnerList(text);
  if (!list.ok) throw new Error(list.error);
  return list.winners;
};
const error = (text: string) => {
  const list = parseWinnerList(text);
  return list.ok ? null : list.error;
};
const winner = (over: Partial<WinnerInput> = {}): WinnerInput => ({ label: "A", usd: "10", mode: "address", address: G, ...over });

const HEAD = "label,usd,address\n";

describe("parseWinnerList", () => {
  it("reads commas, tabs from a spreadsheet, and semicolons the same way", () => {
    const expected = [winner({ label: "Team A", usd: "400.00" }), winner({ label: "Team B", usd: "250", mode: "claim", address: "" })];
    for (const d of [",", "\t", ";"]) expect(winners(`label${d}usd${d}address\r\nTeam A${d}400.00${d}${G}\r\n\r\nTeam B${d}250${d}\r\n`), JSON.stringify(d)).toEqual(expected);
  });

  it("takes the three columns in any order, under a few exact names", () => {
    for (const h of ["address,label,usd", "Wallet,Team,Prize (USD)", "Public key,Winner name,Amount in US dollars", "stellar_address,Name,amount_usd"]) {
      expect(winners(`${h}\n${G},Team A,$400`), h).toEqual([winner({ label: "Team A", usd: "$400" })]);
    }
    expect(winners(`label\t\tusd\taddress\nA\t\t10\t${G}`)).toEqual([winner()]); // an empty spacer column
  });

  it("gives a claim link when the address is empty", () => {
    expect(parseWinnerList(`${HEAD}A,10\nB,20,\nC,5,${G}`)).toMatchObject({ ok: true, claims: 2 });
  });

  it("reads quotes, commas inside quotes, and a byte-order mark", () => {
    expect(winners(`\uFEFF${HEAD}"Team ""A"", Lagos","1,250.00",${G}`)).toEqual([winner({ label: 'Team "A", Lagos', usd: "1,250.00" })]);
  });

  // Regression: "Payout in XLM,2026" used to become a winner of $2,026 with a claim link.
  it("never takes a title for a winner", () => {
    const titles = ["Payout in XLM,2026", "Payout in XLM", "Spring prizes,,", "Winners,2026", "Name,2026", "Team,50", "Prizes 2026,1000,", "Total,1000", `Paid from,1,${G}`];
    for (const t of titles) {
      expect(error(`${t}\nA,50,${G}`), t).toMatch(/^The first line must be the heading: label,usd,address/);
      expect(error(`${t}\n${HEAD}A,50,${G}`), t).toMatch(/^The first line must be the heading/);
    }
  });

  it("refuses a list without a heading, even a tidy one, and says what to do", () => {
    for (const list of [`Team A,400.00,${G}`, "A,10\nB,20", `Team A\t50\t${G}`, `${G},50`, `50,A,${G}`]) expect(error(list), list).toMatch(/If it is a winner, put the heading above it/);
    expect(error("Nom,Montant,Adresse\nA,50,")).toMatch(/must be the heading/);
    expect(error("Payout in XLM,2026")).toContain('Yours is "Payout in XLM, 2026"');
  });

  it("says exactly how to rename an amount column", () => {
    for (const h of ["Prize", "Amount", "Reward", "Payout", "Amount (XLM)", "Amount (EUR)", "Prize in NGN", "Prize (€)", "Prize (%)", "XLM amount", "A$ amount", "Prize CAD", "USDC", "Price"]) {
      expect(error(`Team,${h},Wallet\nA,50,${G}`), h).toContain(`Rename "${h}" to usd, but only if the amounts are in US dollars. If they are in XLM or anything else, convert them first.`);
    }
  });

  // Regression, judge rounds 2 and 3: XLM amounts were paid as dollars because the import
  // guessed what a heading meant, or left out the column that said so.
  it("stops at every column it doesn't know, whatever it is called", () => {
    for (const h of ["Asset", "Currency", "Token", "Unit", "Notes", "Devise", "Email", "x"]) {
      expect(error(`Name,USD,Wallet,${h}\nA,50,${G},XLM`), h).toContain(`Delete these columns: "${h}"`);
      expect(error(`${h},Name,USD,Wallet\n,A,50,${G}`), h).toContain(`"${h}"`);
    }
    expect(error(`Name,USD,Amount (XLM),Wallet\nA,50,433,${G}`)).toContain('Delete these columns: "Amount (XLM)"');
    expect(error(`Name,USD,Wallet,\nA,50,${G},XLM`)).toMatch(/Delete these columns: the one without a heading/);
    expect(error(`Name,USD,Wallet\nA,50,${G},XLM`)).toMatch(/more than three columns/);
    expect(error(`Name,,USD,Wallet\nA,XLM,50,${G}`)).toMatch(/one without a heading/);
  });

  // Regression: "Delete ... Stellar wallet address. Add an address column. Leave it empty" made
  // every winner a claim link for anyone who followed it.
  it("says rename, never delete, for the column that holds the addresses", () => {
    for (const h of ["Stellar wallet address", "Public address", "Your Stellar address", "XLM address", "Payout account", "Where"]) {
      const message = error(`Name,USD,${h}\nA,50,${G}`);
      expect(message, h).toContain(`Rename "${h}" to address.`);
      expect(message, h).not.toMatch(/Delete|Leave it empty/);
    }
    expect(error(`Full name,Prize,Stellar wallet address\nA,50,${G}`)).toBe('The list needs exactly three columns: label, usd and address. Rename "Full name" to label. Labels are public, so use nicknames. Rename "Prize" to usd, but only if the amounts are in US dollars. If they are in XLM or anything else, convert them first. Rename "Stellar wallet address" to address.');
    expect(error(`Name,USD,Wallet A,Wallet B\nA,50,${G},${G}`)).toContain('Rename the right one of "Wallet A", "Wallet B" to address and delete the rest.');
    // The column with the right name is empty and the addresses sit in another one.
    const blank = error(`Name,USD,Wallet,Your Stellar address\nA,50,,${G}`);
    expect(blank).toContain('There are Stellar addresses in "Your Stellar address". Keep only the column with the winners\' addresses and name it address.');
    expect(blank).not.toMatch(/Delete/);
    expect(error("Name,USD,Email address\nA,50,a@b.c")).toMatch(/Delete these columns: "Email address".*Add an address column/);
  });

  // Regression: a second list below the first, in XLM, showed 433 XLM as $433.00.
  it("stops where a second list starts", () => {
    for (const h of ["Team,Amount (XLM),Wallet", "label,usd,address", "Nom,Montant,Adresse"]) expect(error(`${HEAD}A,50,${G}\n${h}\nB,433,${G}`), h).toMatch(/Winner 2 has ".+" where the amount goes.*If a second list starts there, add one list at a time/);
  });

  it("never takes a title below the heading for a winner either", () => {
    for (const t of ["Payout in XLM,2026", "Payout in XLM,2026,", "Prizes,500", "Winners in NGN,1000"]) expect(error(`${HEAD}${t}\nA,50,${G}`), t).toMatch(/Winner 1, ".+", looks like a title.*not in US dollars, convert them first/);
    expect(error(`${HEAD}Spring Hackathon,2026\nA,50,`)).toMatch(/2026 looks like a year.*write 2026.00/);
    expect(error(`${HEAD}Second place\nA,50,`)).toMatch(/has no amount and no address/);
    expect(winners(`${HEAD}Team A,2026.00\nTeam B,2026,${G}`)).toHaveLength(2);
  });

  // Regression: a stray quote mark swallowed three winners into one odd label.
  it("stops when a stray quote runs over several lines", () => {
    expect(error(`${HEAD}A,10,\n"B,20,\nC,30,\nD,40,\nE",50,`)).toMatch(/Winner 2 runs over more than one line.*stray quote mark/);
    expect(error(`${HEAD}"A,10,"\nB,20,`)).toMatch(/has no amount and no address/);
  });

  it("lists every change at once, for a normal form export", () => {
    const message = error(`Timestamp,Email,Team name,Prize,Stellar address\n1/2/2026,a@b.c,A,50,${G}`);
    expect(message).toContain('Rename "Prize" to usd');
    expect(message).toContain('Delete these columns: "Timestamp", "Email"');
    expect(message).not.toMatch(/Add a/);
  });

  it("needs each column once", () => {
    expect(error("label,usd\nA,10")).toMatch(/Add an address column/);
    expect(error(`label,address\nA,${G}`)).toMatch(/Add a usd column with the amounts in US dollars/);
    expect(error(`usd,address\n,${G}`)).toMatch(/Add a label column/);
    expect(error(`Team,Name,USD,Wallet\nA,B,10,${G}`)).toMatch(/Keep only one label column: "Team", "Name"/);
    expect(error(`label,usd,Prize (USD),address\nA,10,20,${G}`)).toMatch(/Keep only one usd column/);
  });

  it("never puts an amount in the wrong place", () => {
    expect(error(`${HEAD}Team A,1,250.00,${G}`)).toMatch(/more than three columns/);
    expect(error(`${HEAD}Team A,1,250`)).toMatch(/number in the address column/);
    expect(error(`${HEAD}Team A,1,250,`)).toMatch(/number in the address column/);
    expect(error(`${HEAD}${G},50,`)).toMatch(/address in the label column/);
    expect(error(`${HEAD}A,${G},50`)).toMatch(/number in the address column/);
    expect(error(`${HEAD}A,${G},`)).toMatch(/where the amount goes/);
    for (const usd of ["50 XLM", "XLM 50", "€50", "50 USDC", "₦500", "A$50", "50%", "fifty", "Prize 2026 (XLM)"]) {
      expect(error(`${HEAD}A,${usd},${G}`), usd).toContain(`has "${usd}" where the amount goes. Every amount must be only a number, in US dollars: convert it first`);
    }
    expect(winners("usd,label,address\n50,2026,")).toEqual([winner({ label: "2026", usd: "50", mode: "claim", address: "" })]);
  });

  it("does not pay a total line", () => {
    for (const total of ["Total,30", "Grand total,30,", ",30", "TOTAL:,30", "Totals,30", "Overall,30", "Prize total,30", "Subtotal,30"]) expect(error(`${HEAD}A,10\nB,20\n${total}`), total).toMatch(/Winner 3 looks like a total/);
    expect(winners(`${HEAD}Totally Spies,10\nB,10`)).toHaveLength(2);
    // In a language it doesn't know, the sum gives it away.
    const list = winners(`${HEAD}A,10\nB,20\nGesamt,30`);
    expect(winnerWarnings(list)[2].usd).toMatch(/add up to exactly this/);
    expect(winnerWarnings(list)[1].usd).toBeUndefined();
  });

  it("stops at a secret key, and not at an address that looks like one", () => {
    expect(error(`${HEAD}A,10,${Keypair.random().secret()}`)).toMatch(/secret key/);
    expect(`MS${"A".repeat(67)}`.search(SECRET_KEY)).toBe(-1);
  });

  it("keeps a wrong amount or address as typed, so the row can show it", () => {
    const list = winners(`${HEAD}A,10,GABC\nTeam A,12.5.0`);
    expect(winnerErrors(list[0]).address).toMatch(/mistake/);
    expect(winnerErrors(list[1]).usd).toBeDefined();
  });

  it("refuses lists it can't import whole", () => {
    for (const empty of ["", " \n", ",,", "\t\t\n\t"]) expect(error(empty), JSON.stringify(empty)).toMatch(/Paste your list/);
    expect(error(HEAD)).toMatch(/no winners/);
    expect(error('"A,10,')).toMatch(/never closed/);
    expect(error(HEAD + "A,1\n".repeat(MAX_WINNERS + 1))).toMatch(/51 winners/);
    expect(winners(HEAD + "A,1\n".repeat(MAX_WINNERS))).toHaveLength(MAX_WINNERS);
  });

  it("accepts nothing without a complete heading, and leaves nothing out of what it accepts", () => {
    // 40,000 random grids of headings, amounts, currencies, titles, addresses and blanks.
    const kinds: Record<string, "label" | "usd" | "address"> = { label: "label", Team: "label", usd: "usd", "Prize (USD)": "usd", address: "address", Wallet: "address" };
    const cells = ["", "", "A", "50", "2026", "250", "1,250", "XLM", "NGN", "$20", "50 EUR", "Payout in XLM", G, G.slice(0, 40), "Amount", "Currency", "Asset", "Total", "%", ...Object.keys(kinds)];
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    let accepted = 0;
    for (let round = 0; round < 40_000; round++) {
      const width = 1 + pick(5);
      const grid = Array.from({ length: 1 + pick(4) }, () => Array.from({ length: width }, () => cells[pick(cells.length)]));
      if (pick(2) === 0) grid.unshift(["label", "usd", "address"]);
      const list = parseWinnerList(grid.map((r) => r.map((c) => (c.includes(",") ? `"${c}"` : c)).join(",")).join("\n"));
      if (!list.ok) continue;
      accepted++;
      const [heading, ...rest] = grid.filter((r) => r.some(Boolean));
      const at = JSON.stringify(grid);
      expect(heading.filter(Boolean).map((h) => kinds[h]).sort(), at).toEqual(["address", "label", "usd"]);
      // Row by row: each cell is where its heading says, and none is missing.
      expect(list.winners.map((w) => [w.label, w.usd, w.address]), at).toEqual(rest.map((r) => (["label", "usd", "address"] as const).map((k) => r[heading.findIndex((h) => kinds[h] === k)] ?? "")));
      expect(list.winners.flatMap((w) => [w.label, w.usd, w.address]).filter(Boolean).length, at).toBe(rest.flat().filter(Boolean).length);
    }
    expect(accepted).toBeGreaterThan(200);
  });

  it("can read its own template", () => {
    expect(winners(LIST_TEMPLATE).map((w) => w.mode)).toEqual(["address", "claim"]);
  });
});

describe("saveBlocker", () => {
  it("never saves around a list that is only previewed", () => {
    expect(saveBlocker(true, 0)).toBe("importing");
    expect(saveBlocker(true, 2)).toBe("importing");
    expect(saveBlocker(false, 2)).toBe("to-fix");
    expect(saveBlocker(false, 0)).toBeNull();
  });
});

describe("checking winners", () => {
  it("says what is wrong with an address", () => {
    const address = (a: string) => winnerErrors(winner({ address: a })).address;
    expect(address(G)).toBeUndefined();
    expect(address("")).toMatch(/Add an address/);
    expect(address(Keypair.random().secret())).toMatch(/secret key/);
    expect(address(deployment.xlmSac)).toMatch(/contract address/);
    expect(address(StrKey.encodeMuxedContract(Buffer.alloc(40, 7)))).toMatch(/contract address/);
    expect(address(`${G.slice(0, -1)}${G.endsWith("A") ? "B" : "A"}`)).toMatch(/mistake/);
    expect(winnerErrors(winner({ mode: "claim", address: "" }))).toEqual({});
  });

  it("caps labels, which are stored on-chain", () => {
    expect(winnerErrors(winner({ label: "x".repeat(60) })).label).toBeUndefined();
    expect(winnerErrors(winner({ label: "x".repeat(61) })).label).toMatch(/at most 60/);
  });

  it("warns about repeats and exchange addresses without blocking them", () => {
    const w = winnerWarnings([winner(), winner({ label: "B" }), winner({ label: "a", mode: "claim" }), winner({ label: "C", address: deployment.sampleWinners!.exchangeBlocked })]);
    expect(w[0]).toEqual({ address: "Same address as winner 2. Both prizes will be paid to it", label: "Same label as winner 3" });
    expect(w[1].address).toMatch(/winner 1/);
    expect(w[2]).toEqual({ label: "Same label as winner 1" });
    expect(w[3].address).toMatch(/exchange address/);
  });
});
