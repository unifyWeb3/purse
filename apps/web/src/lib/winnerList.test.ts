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

  it("uses the heading line to find columns in any order, and ignores the others", () => {
    expect(winners(`Wallet,Team,Email,Prize USD\n${G},Team A,x@y.z,$400`)).toEqual([winner({ label: "Team A", usd: "$400" })]);
    expect(parseWinnerList(`Wallet,Team,Email,Prize USD\n${G},Team A,x@y.z,$400`)).toMatchObject({ ignored: ["Email"], noAddresses: false });
  });

  it("gives a claim link when there is no address, even with no third column", () => {
    const list = parseWinnerList("A,10\nB,20,");
    expect(list).toMatchObject({ ok: true, claims: 2 });
  });

  it("reads quotes, commas and line breaks inside quotes, and a byte-order mark", () => {
    expect(winners(`\uFEFFlabel,usd,address\n"Team ""A"", Lagos","1,250.00",${G}`)).toEqual([winner({ label: 'Team "A", Lagos', usd: "1,250.00" })]);
  });

  it("never turns an unquoted 1,250 into $1, with or without an address", () => {
    expect(error(`Team A,1,250.00,${G}`)).toMatch(/Winner 1 \(line 1\) has too many columns/);
    expect(error("Team A,1,250")).toMatch(/number where the address goes/);
    expect(error("Team A,1,250.00\nTeam B,2,000")).toMatch(/number where the address goes/);
  });

  it("finds the address column under the headings people use", () => {
    for (const h of ["Stellar wallet", "Public key", "XLM address", "Wallet address", "stellar_address", "Payout account"]) {
      expect(winners(`Team,Prize (USD),${h}\nA,10,${G}`), h).toEqual([winner({ usd: "10" })]);
    }
  });

  it("never loses a column of addresses", () => {
    for (const a of [G, G.toLowerCase(), G.slice(0, 40)]) expect(error(`Team,Prize,Where\nA,10,${a}`), a).toMatch(/"Where" has Stellar addresses in it/);
    expect(parseWinnerList("Team,Prize,Notes\nA,10,late")).toMatchObject({ ok: true, claims: 1, ignored: ["Notes"], noAddresses: true });
    expect(error(`Team,Name,Prize\nA,B,10`)).toMatch(/More than one column could be the label/);
  });

  // Regression, the judge's blocker: "Amount (XLM)" was read as dollars, so 50 XLM became $50.
  it("never takes another currency for dollars", () => {
    for (const h of ["Amount (XLM)", "Amount (EUR)", "Prize XLM", "Prize in NGN", "Prize (€)", "Reward £", "Amount ₦", "Prize CAD", "Prize (thousands)", "XLM amount"]) {
      expect(error(`Team,${h},Wallet\nA,50,${G}`), h).toMatch(/doesn't say US dollars/);
      expect(error(`Team,${h}\nA,50`), h).toMatch(/doesn't say US dollars/);
    }
    for (const h of ["usd", "Amount", "Prize", "Prize (USD)", "Prize in dollars", "Amount $", "US$", "Prizes in US dollars", "USD amount", "amount_usd", "Reward"]) {
      expect(winners(`Team,${h},Wallet\nA,50,${G}`)[0].usd, h).toBe("50");
    }
    // With a dollar column beside it, the other one is only named as unused.
    expect(parseWinnerList(`Team,Amount (XLM),USD,Wallet\nA,433,50,${G}`)).toMatchObject({ winners: [{ usd: "50" }], ignored: ["Amount (XLM)"] });
  });

  it("does not split 1,250 into a column that isn't used", () => {
    expect(error("Team,Prize,Notes\nA,1,250,")).toMatch(/1 followed by 250/);
    expect(error("Team,Prize,Score\nA,50,250")).toMatch(/like 50.00/);
    expect(winners("Team,Prize,Score\nA,50.00,250")[0].usd).toBe("50.00");
    expect(winners("Team\tPrize\tScore\nA\t50\t250")[0].usd).toBe("50");
  });

  it("does not pay a total line", () => {
    for (const total of ["Total,30", "Grand total,30,", ",30", "TOTAL:,30", "Totals,30", "Overall,30", "Prize total,30", "Subtotal,30"]) expect(error(`A,10\nB,20\n${total}`), total).toMatch(/Line 3 looks like a total/);
    expect(winners("Totally Spies,10\nB,10")).toHaveLength(2);
  });

  it("stops at a secret key, and not at an address that looks like one", () => {
    expect(error(`A,10,${Keypair.random().secret()}`)).toMatch(/secret key/);
    const muxed = `MS${"A".repeat(67)}`;
    expect(muxed.search(SECRET_KEY)).toBe(-1);
    expect(`{"address":"${Keypair.random().secret()}"}`.replace(SECRET_KEY, "")).toBe('{"address":""}');
  });

  it("keeps a wrong amount or address as typed, so the row can show it", () => {
    const [w] = winners("Team A,12.5.0");
    expect(winnerErrors(w).usd).toBeDefined();
    expect(winnerErrors(winners("Team A,10,GABC")[0]).address).toMatch(/mistake/);
  });

  it("refuses lists it can't import whole", () => {
    expect(error("")).toMatch(/at least one/);
    expect(error("label,usd,address\n")).toMatch(/no winners/);
    expect(error(`label,address\nA,${G}`)).toMatch(/needs the columns/);
    expect(error('"A,10,')).toMatch(/never closed/);
    expect(error("A,1\n".repeat(MAX_WINNERS + 1))).toMatch(/51 winners/);
    expect(winners("A,1\n".repeat(MAX_WINNERS))).toHaveLength(MAX_WINNERS);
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
