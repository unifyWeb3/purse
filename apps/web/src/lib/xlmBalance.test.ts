import { describe, expect, it } from "vitest";
import { stroopsToKitAmount } from "./xlmBalance";

describe("stroopsToKitAmount", () => {
  it("is exact for every realistic prize", () => {
    for (let i = 0n; i < 20_000n; i++) {
      const stroops = 1_000n + i * 7_919_333n; // up to about 15,800 XLM, all kinds of fractions
      const [whole, fraction = ""] = String(stroopsToKitAmount(stroops)).split(".");
      expect(BigInt(whole + fraction.padEnd(7, "0"))).toBe(stroops);
    }
  });

  it("refuses an amount a number can't hold exactly", () => {
    expect(() => stroopsToKitAmount(123_456_789_012_345_678n)).toThrow(RangeError);
  });
});
