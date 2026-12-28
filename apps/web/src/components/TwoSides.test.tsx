import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Entry, Run } from "@purse/client";
import { TwoSides } from "./TwoSides";

const entry = (index: number, over: Partial<Entry> = {}): Entry => ({
  index, label: `W${index}`, usdCents: 3000n, destination: { kind: "claim", pubkeyHex: "ab".repeat(32) }, deadline: 4_000_000_000, status: "held", stroops: 259_4361322n, claimedAt: 0, claimTo: null, ...over,
});
const rate = { reflector: "C", redstone: "C", reflectorPrice: 11_570_785_000_000n, redstonePrice: 11_556_294_000_000n, medianPrice: 11_563_539_500_000n, observedAt: 1_798_318_800 };
const run = {
  id: 1n, organizer: "G", name: "Spring", createdAt: 1, totalUsdCents: 3000n, status: "paid", entries: [entry(0)], refusals: [], receipt: null,
  receipts: [{ rate, payouts: [{ entryIndex: 0, usdCents: 3000n, stroops: 259_4361322n, status: "held" }], paidUsdCents: 3000n, paidStroops: 259_4361322n }],
} as unknown as Run;
const html = (load: Parameters<typeof TwoSides>[0]["load"]) => renderToStaticMarkup(<TwoSides load={load} />);

describe("one prize, two sides", () => {
  it("shows the same dollars, XLM and rate on both sides", () => {
    const page = html({ state: "ready", data: run });
    const sides = page.split('role="tabpanel"').slice(1);
    expect(sides).toHaveLength(2);
    for (const side of sides) {
      expect(side).toContain("$30.00");
      expect(side).toContain("259.4361322 XLM");
      expect(side).toContain("$0.11563539");
    }
  });
  it("is a tab list with one tab selected and the other side unreachable", () => {
    const page = html({ state: "ready", data: run });
    expect(page).toMatch(/role="tablist"/);
    expect(page.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(page).toMatch(/data-on="false" inert/);
  });
  it("is a skeleton while reading and gone when the network fails or nothing was paid", () => {
    expect(html({ state: "loading" })).toMatch(/Reading a real payment/);
    expect(html({ state: "error" })).toBe("");
    expect(html({ state: "undeployed" })).toBe("");
    expect(html({ state: "ready", data: { ...run, receipts: [] } as Run })).toBe("");
  });
});
