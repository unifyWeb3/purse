import { describe, expect, it } from "vitest";
import { nameList,
  formatBps, formatDuration, formatRate, formatUsdCents, formatXlm, formatXlmPerUsd, parseUsdToCents, quoteStroops, formatUtcTime, formatAge,
} from "./format";
import { limitsText, limitPercent, limitDuration } from "./limits";

describe("money formatting", () => {
  it("formats USD cents exactly", () => {
    expect(formatUsdCents(0n)).toBe("$0.00");
    expect(formatUsdCents(5n)).toBe("$0.05");
    expect(formatUsdCents(40000n)).toBe("$400.00");
    expect(formatUsdCents(1_000_000n)).toBe("$10,000.00");
    expect(formatUsdCents(12_345_678_901n)).toBe("$123,456,789.01");
    expect(formatUsdCents(null)).toBe("unavailable");
    expect(formatUsdCents(undefined)).toBe("unavailable");
  });

  it("formats XLM with 7 decimals and no float drift", () => {
    expect(formatXlm(42_645_741_822n)).toBe("4,264.5741822");
    expect(formatXlm(1n)).toBe("0.0000001");
    expect(formatXlm(10_000_000n)).toBe("1.0000000");
    expect(formatXlm(10_000_000n, 2)).toBe("1.00");
    expect(formatXlm(null)).toBe("unavailable");
  });

  it("formats 14-dp prices without rounding up, and zero is unavailable", () => {
    expect(formatRate(9_379_600_000_000n)).toBe("0.093796");
    expect(formatRate(9_379_699_999_999n)).toBe("0.09379699");
    expect(formatRate(0n)).toBe("unavailable");
    expect(formatRate(null)).toBe("unavailable");
  });

  it("shows XLM per dollar from the median", () => {
    expect(formatXlmPerUsd(9_379_600_000_000n)).toBe("10.6614354");
    expect(formatXlmPerUsd(0n)).toBe("unavailable");
  });

  it("formats basis points and durations", () => {
    expect(formatBps(200)).toBe("2.00%");
    expect(formatBps(3)).toBe("0.03%");
    expect(formatDuration(900)).toBe("15m");
    expect(formatDuration(21_600)).toBe("6h");
    expect(formatDuration(22_320)).toBe("6h 12m");
    expect(formatDuration(null)).toBe("unavailable");
    expect(formatUtcTime(0)).toBe("unavailable");
    expect(formatAge(1000, 0)).toBe("unavailable");
  });

  it("shows the oracle limits as 15 min / 6 h / 2%", () => {
    expect(limitsText({ reflectorMaxAge: 900, redstoneMaxAge: 21_600, maxDivergenceBps: 200 })).toBe("15 min / 6 h / 2%");
    expect(limitPercent(25)).toBe("0.25%");
    expect(limitPercent(150)).toBe("1.5%");
    expect(limitDuration(45)).toBe("45 s");
  });
});

describe("USD input parsing", () => {
  it("parses to integer cents", () => {
    expect(parseUsdToCents("400")).toEqual({ ok: true, cents: 40000n });
    expect(parseUsdToCents("$1,234.5")).toEqual({ ok: true, cents: 123450n });
    expect(parseUsdToCents("0.01")).toEqual({ ok: true, cents: 1n });
  });
  it("rejects zero, negatives, bad text and extra decimals", () => {
    for (const bad of ["", "0", "0.00", "-5", "abc", "1.234", "1e3"]) {
      expect(parseUsdToCents(bad).ok).toBe(false);
    }
  });
  it("never reads a decimal comma as a thousands mark", () => {
    for (const bad of ["12,50", "1,2", "1.250,00", "1,25", "12,5000", ",500", "1 250"]) expect(parseUsdToCents(bad).ok, bad).toBe(false);
    expect(parseUsdToCents("1,250")).toEqual({ ok: true, cents: 125_000n });
    expect(parseUsdToCents("$ 1,234,567.89")).toEqual({ ok: true, cents: 123_456_789n });
  });
});

describe("USD cents → stroops (bigint, floor)", () => {
  const median = 9_379_600_000_000n; // 0.093796 USD per XLM
  it("matches the contract formula", () => {
    expect(quoteStroops(40000n, median)).toBe(42_645_741_822n);
    expect(quoteStroops(100n, median)).toBe(106_614_354n);
  });
  it("never over-pays: stroops * median <= cents * 1e19", () => {
    for (const cents of [1n, 7n, 123_457n, 999_999_999_999n]) {
      for (const m of [1_000_000_000n, 9_379_600_000_000n, 31_234_567_891_011n]) {
        const s = quoteStroops(cents, m);
        expect(s * m <= cents * 10n ** 19n).toBe(true);
        expect((s + 1n) * m > cents * 10n ** 19n).toBe(true);
      }
    }
  });
  it("exceeds Number precision without drift", () => {
    const s = quoteStroops(99_999_999_999_999n, 1n);
    expect(s).toBe(99_999_999_999_999n * 10n ** 19n);
  });
  it("rejects invalid inputs", () => {
    expect(() => quoteStroops(1n, 0n)).toThrow();
    expect(() => quoteStroops(-1n, 1n)).toThrow();
  });
});

describe("nameList", () => {
  it("names a few and counts the rest", () => {
    const w = (label: string) => ({ label });
    expect(nameList([w("Ada O."), w("Bo")])).toBe("Ada O., Bo");
    expect(nameList(["a", "b", "c"].map(w), 2)).toBe("a, b and 1 more");
  });
});
