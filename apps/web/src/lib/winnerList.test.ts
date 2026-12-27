import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";
import { LIST_TEMPLATE, MAX_WINNERS, parseWinnerList, winnerErrors, winnerWarnings, type WinnerInput } from "./winnerList";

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
  });

  it("gives a claim link when there is no address, even with no third column", () => {
    const list = parseWinnerList("A,10\nB,20,");
    expect(list).toMatchObject({ ok: true, claims: 2 });
  });

  it("reads quotes, commas and line breaks inside quotes, and a byte-order mark", () => {
    expect(winners(`\uFEFFlabel,usd,address\n"Team ""A"", Lagos","1,250.00",${G}`)).toEqual([winner({ label: 'Team "A", Lagos', usd: "1,250.00" })]);
  });

  it("never turns an unquoted 1,250 into $1", () => {
    expect(error(`Team A,1,250.00,${G}`)).toMatch(/Winner 1 \(line 1\) has too many columns/);
  });

  it("keeps a wrong amount or address as typed, so the row can show it", () => {
    const [w] = winners("Team A,12.5.0");
    expect(winnerErrors(w).usd).toBeDefined();
    expect(winnerErrors(winners("Team A,10,GABC")[0]).address).toMatch(/mistake/);
  });

  it("refuses lists it can't import whole", () => {
    expect(error("")).toMatch(/at least one/);
    expect(error("label,usd,address\n")).toMatch(/no winners/);
    expect(error("label,address\nA,G")).toMatch(/needs the columns/);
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
