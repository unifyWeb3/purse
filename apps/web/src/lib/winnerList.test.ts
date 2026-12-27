import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";
import { LIST_TEMPLATE, MAX_WINNERS, SECRET_KEY, parseWinnerList, winnerErrors, winnerWarnings, type WinnerInput } from "./winnerList";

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

describe("parseWinnerList", () => {
  it("reads commas, tabs from a spreadsheet, and semicolons the same way", () => {
    const expected = [winner({ label: "Team A", usd: "400.00" }), winner({ label: "Team B", usd: "250", mode: "claim", address: "" })];
    for (const d of [",", "\t", ";"]) expect(winners(`Team A${d}400.00${d}${G}\r\nTeam B${d}250${d}\r\n`), JSON.stringify(d)).toEqual(expected);
  });

  it("uses the heading to find the three columns in any order", () => {
    for (const h of ["address,label,usd", "Wallet,Team,Prize (USD)", "Public key,Winner name,Amount in US dollars", "stellar_address,Name,amount_usd"]) {
      expect(winners(`${h}\n${G},Team A,$400`), h).toEqual([winner({ label: "Team A", usd: "$400" })]);
    }
    expect(winners(`label\t\tusd\taddress\nA\t\t10\t${G}`)).toEqual([winner()]); // an empty spacer column
  });

  it("gives a claim link when there is no address", () => {
    expect(parseWinnerList("A,10\nB,20,")).toMatchObject({ ok: true, claims: 2 });
    expect(parseWinnerList("label,usd,address\nA,10,")).toMatchObject({ ok: true, claims: 1 });
  });

  it("reads quotes, commas and line breaks inside quotes, and a byte-order mark", () => {
    expect(winners(`\uFEFFlabel,usd,address\n"Team ""A"", Lagos","1,250.00",${G}`)).toEqual([winner({ label: 'Team "A", Lagos', usd: "1,250.00" })]);
  });

  // Regression, three judge rounds: XLM amounts were paid as dollars because the import guessed
  // what a heading meant, or left out the column that said so.
  it("stops at every column it doesn't know, whatever it is called", () => {
    const amounts = ["Amount", "Prize", "Amount (XLM)", "Amount (EUR)", "Prize in NGN", "Prize (€)", "Prize (%)", "Reward #", "XLM amount", "A$ amount", "Montant", "Prize CAD", "USDC"];
    for (const h of amounts) expect(error(`Team,${h},Wallet\nA,50,${G}`), h).toMatch(/doesn't know the column/);
    for (const h of ["Asset", "Currency", "Token", "Unit", "Notes", "Devise", "Email", "x"]) {
      expect(error(`Name,USD,Wallet,${h}\nA,50,${G},XLM`), h).toContain(`"${h}"`);
      expect(error(`${h},Name,USD,Wallet\n,A,50,${G}`), h).toContain(`"${h}"`);
    }
    expect(error(`Name,USD,Wallet,\nA,50,${G},XLM`)).toMatch(/without a heading/);
    expect(error(`Name,USD,Wallet\nA,50,${G},XLM`)).toMatch(/more than three columns/);
    expect(error(`A,50,${G},XLM`)).toMatch(/more than three columns/);
  });

  it("stops when the first line is neither the heading nor a winner", () => {
    for (const h of ["Nom,Montant (XLM),Adresse", "Payout in XLM", "Spring prizes,,", "A,50 XLM,", "Name;Betrag;Adresse"]) expect(error(`${h}\nA,50,${G}`), h).toMatch(/isn't a winner|doesn't know the column/);
  });

  it("needs each column once", () => {
    expect(error("label,usd\nA,10")).toMatch(/no address column/);
    expect(error(`label,address\nA,${G}`)).toMatch(/no usd column/);
    expect(error(`usd,address\n10,${G}`)).toMatch(/no label column/);
    expect(error(`Team,Name,USD,Wallet\nA,B,10,${G}`)).toMatch(/More than one column could be the label/);
  });

  it("never turns an unquoted 1,250 into $1", () => {
    expect(error(`Team A,1,250.00,${G}`)).toMatch(/more than three columns/);
    expect(error("Team A,1,250")).toMatch(/number where the address goes/);
    expect(error("label,usd,address\nTeam A,1,250,")).toMatch(/number where the address goes/);
  });

  it("notices columns in another order without a heading", () => {
    expect(error(`${G},50`)).toMatch(/address where the label goes/);
    expect(error(`50,A,${G}`)).toMatch(/isn't a winner/);
  });

  it("does not pay a total line", () => {
    for (const total of ["Total,30", "Grand total,30,", ",30", "TOTAL:,30", "Totals,30", "Overall,30", "Prize total,30", "Subtotal,30"]) expect(error(`A,10\nB,20\n${total}`), total).toMatch(/Winner 3 \(line 3\) looks like a total/);
    expect(winners("Totally Spies,10\nB,10")).toHaveLength(2);
    // In a language it doesn't know, the sum gives it away.
    const list = winners("A,10\nB,20\nGesamt,30");
    expect(winnerWarnings(list)[2].usd).toMatch(/add up to exactly this/);
    expect(winnerWarnings(list)[1].usd).toBeUndefined();
  });

  it("stops at a secret key, and not at an address that looks like one", () => {
    expect(error(`A,10,${Keypair.random().secret()}`)).toMatch(/secret key/);
    expect(`MS${"A".repeat(67)}`.search(SECRET_KEY)).toBe(-1);
  });

  it("keeps a wrong amount or address as typed, so the row can show it", () => {
    const list = winners(`A,10,GABC\nTeam A,12.5.0\nB,50 XLM,${G}`);
    expect(winnerErrors(list[0]).address).toMatch(/mistake/);
    expect(winnerErrors(list[1]).usd).toBeDefined();
    expect(winnerErrors(list[2]).usd).toBeDefined();
  });

  it("refuses lists it can't import whole", () => {
    for (const empty of ["", " \n", ",,", "\t\t\n\t"]) expect(error(empty), JSON.stringify(empty)).toMatch(/at least one/);
    expect(error("label,usd,address\n")).toMatch(/no winners/);
    expect(error('"A,10,')).toMatch(/never closed/);
    expect(error("A,1\n".repeat(MAX_WINNERS + 1))).toMatch(/51 winners/);
    expect(winners("A,1\n".repeat(MAX_WINNERS))).toHaveLength(MAX_WINNERS);
  });

  it("never accepts a list while leaving something out of it", () => {
    // Random grids of headings, amounts, currencies, addresses and blanks, 20,000 of them.
    const cells = ["", "", "A", "50", "1", "250", "1,250", "XLM", "NGN", "$20", "50 EUR", G, G.slice(0, 40), "label", "usd", "address", "Team", "Amount", "Currency", "Asset", "Prize (USD)", "Wallet", "Total", "%"];
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    let accepted = 0;
    for (let round = 0; round < 20_000; round++) {
      const width = 1 + pick(5);
      const known = pick(2) === 0; // half of them start with a good heading, so that many are accepted
      const grid = Array.from({ length: 1 + pick(4) }, () => Array.from({ length: width }, () => cells[pick(cells.length)]));
      if (known) grid.unshift(["label", "usd", "address"]);
      const list = parseWinnerList(grid.map((r) => r.map((c) => (c.includes(",") ? `"${c}"` : c)).join(",")).join("\n"));
      if (!list.ok) continue;
      accepted++;
      const got = list.winners.flatMap((w) => [w.label, w.usd, w.address]).filter(Boolean).sort();
      const all = grid.flat().filter(Boolean).sort();
      const heading = got.length === all.length ? [] : grid.find((r) => r.some(Boolean))!.filter(Boolean);
      expect([...got, ...heading].sort(), JSON.stringify(grid)).toEqual(all);
      if (heading.length > 0) for (const h of heading) expect(["label", "usd", "address", "Team", "Prize (USD)", "Wallet"], JSON.stringify(grid)).toContain(h);
    }
    expect(accepted).toBeGreaterThan(500);
  });

  it("can read its own template", () => {
    expect(winners(LIST_TEMPLATE).map((w) => w.mode)).toEqual(["address", "claim"]);
  });
});

describe("checking winners", () => {
  it("says what is wrong with an address", () => {
    const address = (a: string) => winnerErrors(winner({ address: a })).address;
    expect(address(G)).toBeUndefined();
    expect(address("")).toMatch(/Add an address/);
    expect(address(Keypair.random().secret())).toMatch(/secret key/);
    expect(address(deployment.xlmSac)).toMatch(/contract address/);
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
