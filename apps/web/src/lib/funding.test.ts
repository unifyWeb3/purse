import { describe, expect, it } from "vitest";
import type { Run } from "@purse/client";
import { canPay, fundingNeed, NOTHING_SEEN, payLink, shortfall, watchBalance } from "./funding";

const TEN_CENTS = 10_000_000_000_000n;
const XLM = 10_000_000n;
const run = (...entries: [string, bigint][]) => ({ entries: entries.map(([status, usdCents]) => ({ status, usdCents })) }) as unknown as Run;

describe("what a run still needs", () => {
  it("is the unpaid prizes at this price, 5% for the price and 5 XLM for fees", () => {
    expect(fundingNeed(run(["pending", 5000n], ["pending", 3000n], ["paid", 9000n], ["held", 9000n]), TEN_CENTS)).toEqual({ winners: 2, prizes: 800n * XLM, room: 45n * XLM, total: 845n * XLM });
  });

  it("is nothing once everyone is paid", () => {
    expect(fundingNeed(run(["paid", 5000n], ["claimed", 100n]), TEN_CENTS)).toEqual({ winners: 0, prizes: 0n, room: 0n, total: 0n });
  });

  it("asks for the difference, rounded up to a whole XLM, and never for less than nothing", () => {
    expect(shortfall(845n * XLM, 800n * XLM)).toBe(45n * XLM);
    expect(shortfall(845n * XLM + 1n, 800n * XLM)).toBe(46n * XLM);
    expect(shortfall(845n * XLM, 845n * XLM)).toBe(0n);
    expect(shortfall(0n, 1n)).toBe(0n);
  });
});

describe("whether it is enough", () => {
  const need = fundingNeed(run(["pending", 10_000n]), TEN_CENTS); // 1,000 XLM of prizes, 1,055 asked for

  it("stays enough when the price moves a little after a sponsor sent what was asked", () => {
    expect(canPay(fundingNeed(run(["pending", 10_000n]), (TEN_CENTS * 97n) / 100n), need.total)).toBe(true);
  });

  it("needs the prizes, 1% and the fees", () => {
    expect(canPay(need, 1015n * XLM)).toBe(true);
    expect(canPay(need, 1015n * XLM - 1n)).toBe(false);
    expect(canPay(fundingNeed(run(["paid", 1n]), TEN_CENTS), 10n ** 12n)).toBe(false);
  });
});

describe("money that lands while the page is open", () => {
  const after = (...balances: (bigint | null)[]) => balances.reduce(watchBalance, NOTHING_SEEN).arrived;

  it("is every rise since the first look", () => {
    expect(after(100n)).toBe(0n);
    expect(after(100n, 100n, 150n, 175n)).toBe(75n);
    expect(after(null, 100n, null, 150n)).toBe(50n);
    expect(after(100n, 40n, 60n)).toBe(20n);
  });
});

describe("the pay link", () => {
  const G = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";

  it("names the wallet, the amount and the test network, as SEP-7 asks", () => {
    const link = payLink(G, 46n * XLM, "Prizes & fees for run 12");
    expect(link).toBe(`web+stellar:pay?destination=${G}&amount=46&msg=Prizes%20%26%20fees%20for%20run%2012&network_passphrase=Test%20SDF%20Network%20%3B%20September%202015`);
    expect(payLink(G, 12_345_000n, "")).toContain("amount=1.2345&");
  });
});
