import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Lock } from "@purse/client/clasp";
import { WriteWinners } from "../components/WriteWinners";
import { encodeJudgeCode } from "../lib/judgeCode";
import JudgeCodePage, { JudgeCodeResult } from "./JudgeCode";
import LockNewPage from "./LockNew";

const text = (node: ReactNode) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
    .replace(/<\/(p|h1|h2|td|th|dd|dt|li|div|span|button|label)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/\s+/g, " ");
const count = (html: string, what: RegExp) => (html.match(what) ?? []).length;

const lock: Lock = { id: 1n, sponsor: "G", name: "Spring", promisedCents: 50_000n, held: 1n, judges: [], needed: 2, lockedAt: 0, decideBy: 1, votes: [], state: { kind: "locked" } };

describe("the judge page", () => {
  const html = renderToStaticMarkup(<MemoryRouter><JudgeCodePage /></MemoryRouter>);
  it("asks for a name and has one primary button", () => {
    expect(text(<JudgeCodePage />)).toContain("Your name, as it will be shown in public");
    expect(html).toContain("Make my judge code");
    expect(count(html, /class="btn primary"/g)).toBe(1);
  });
  it("says which passkey will be used again", () => {
    const g = globalThis as unknown as { localStorage?: unknown };
    g.localStorage = { getItem: () => JSON.stringify([{ keyHex: `04${"cd".repeat(64)}`, credentialId: "a" }]) };
    try {
      expect(text(<JudgeCodePage />)).toContain("with the mark cdcdcdcd will be used again");
    } finally {
      delete g.localStorage;
    }
  });
  it("gives a reason next to the button when the device can't make a passkey", () => {
    // Server rendering has no browser, so no passkey support.
    expect(html).toMatch(/disabled=""[^>]*>Make my judge code/);
    expect(text(<JudgeCodePage />)).toContain("This browser can't make a passkey");
  });
  it("shows the code with a copy button and what to do with it", () => {
    const code = encodeJudgeCode({ name: "Ife", keyHex: `04${"ab".repeat(64)}` });
    const out = text(<JudgeCodeResult code={code} name="Ife" again={false} />);
    expect(out).toContain(code);
    expect(out).toContain("Copy code");
    expect(out).toContain("Send this code to the organizer");
    expect(out).toContain("Use this same browser and device");
    expect(out).toContain("Your mark: abababab");
    expect(out).toContain("Ask the organizer whether they see the same mark next to your name.");
  });
});

describe("the lock form", () => {
  it("shows its fields, the plain summary and one primary button with a reason", () => {
    const html = renderToStaticMarkup(<MemoryRouter><LockNewPage /></MemoryRouter>);
    const out = text(<LockNewPage />);
    for (const s of ["Name of the event", "Prizes in total, in US dollars", "How many judges must sign", "Days to decide", "Dollars promised", "XLM to lock", "live rate plus a 20% cushion", "What isn't needed comes back to your wallet.", "Signatures needed", "Decide by"]) expect(out).toContain(s);
    expect(count(html, /class="btn primary"/g)).toBe(1);
    expect(out).toContain("Connect wallet");
    expect(out).toContain("Check each mark with the judge in a call or in person.");
    expect(out).toContain("Lock prizes");
    expect(out).toContain("Give the event a name first");
    expect(out).not.toMatch(/—/);
  });
});

describe("writing the winners of a lock", () => {
  const html = renderToStaticMarkup(<WriteWinners lock={lock} onList={() => {}} />);
  it("says the total, that claim links are not possible, and why the button waits", () => {
    const out = text(<WriteWinners lock={lock} onList={() => {}} />);
    expect(out).toContain("add up to $500.00");
    expect(out).toContain("A lock can't make claim links yet");
    expect(out).toContain("At most 20 winners");
    expect(html).toMatch(/class="btn primary"[^>]*disabled=""/);
    expect(out).toContain("Paste your list first");
    expect(count(html, /class="btn primary"/g)).toBe(1);
  });
});
