import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Entry, EntryStatus, Receipt } from "@purse/client";
import { ConservationLine } from "./Conservation";

const entry = (index: number, status: EntryStatus, stroops: bigint): Entry => ({
  index, label: `w${index}`, usdCents: 1000n, deadline: 0, status, stroops, claimedAt: 0, claimTo: null,
  destination: { kind: "wallet", address: "G" },
});
const receipt = (stroops: bigint): Receipt => ({ rate: {} as Receipt["rate"], payouts: [], paidUsdCents: 0n, paidStroops: stroops });
const html = (receipts: Receipt[], entries: Entry[]) => renderToStaticMarkup(createElement(ConservationLine, { run: { receipts, entries } }));

describe("ConservationLine", () => {
  it("shows the sentence with a check mark when funded = paid + held + returned (two rounds, one reclaimed)", () => {
    const out = html([receipt(1_000_000n), receipt(500_000n)], [entry(0, "paid", 1_000_000n), entry(1, "held", 300_000n), entry(2, "reclaimed", 200_000n)]);
    expect(out).toContain('data-state="balanced"');
    expect(out).toContain("✓");
    expect(out).toContain("Funded 0.1500000 XLM = paid 0.1000000 + held for claims 0.0300000 + returned 0.0200000");
  });

  it("says nothing funded yet — and invents no numbers — before the first payment", () => {
    const out = html([], [entry(0, "pending", 0n)]);
    expect(out).toContain('data-state="empty"');
    expect(out).toContain("Nothing funded yet");
    expect(out).not.toContain("✓");
    expect(out).not.toContain("Funded ");
  });

  it("shows an explicit 'Does not add up' error and no check mark on a mismatch", () => {
    const out = html([receipt(1_000_000n)], [entry(0, "paid", 900_000n)]);
    expect(out).toContain('data-state="mismatch"');
    expect(out).toContain("Does not add up");
    expect(out).toContain("funded is higher");
    expect(out).not.toContain("✓");
  });
});
