import { describe, expect, it } from "vitest";
import { quoteStroops } from "./format";
import { shortfall } from "./shortfall";

describe("a lock whose XLM lost value", () => {
  const at = (dollars: number) => BigInt(Math.round(dollars * 1e14));
  const held = (quoteStroops(10_000n, at(0.1)) * 120n) / 100n;
  it("has enough while the price is within the cushion", () => {
    expect(shortfall(10_000n, held, at(0.1))).toBeNull();
    expect(shortfall(10_000n, held, at(0.0834))).toBeNull();
  });
  it("says what is missing, and asks for a little more than that", () => {
    const price = at(0.07);
    const short = shortfall(10_000n, held, price)!;
    expect(short.missing).toBe(quoteStroops(10_000n, price) - held);
    expect(shortfall(10_000n, held + short.missing, price)).toBeNull();
    expect(shortfall(10_000n, held + short.add, at(0.067))).toBeNull();
  });
});
