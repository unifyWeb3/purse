import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { NewEntry } from "@purse/client";
import type { Ballot, Lock } from "@purse/client/clasp";
import { StrKey } from "@stellar/stellar-sdk";
import { WriteWinners } from "../components/WriteWinners";
import { clasp } from "../hooks/useLock";
import { encodeJudgeCode, keyMark } from "../lib/judgeCode";
import { agentRequest } from "../lib/lockList";
import JudgeCodePage, { JudgeCodeResult } from "./JudgeCode";
import { Action } from "./Lock";
import LockIntroPage from "./LockIntro";
import LockNewPage from "./LockNew";
import ProofPage from "./Proof";
import SealedLock from "./SealedLock";

const text = (node: ReactNode) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
    .replace(/<\/(p|h1|h2|td|th|dd|dt|li|div|span|button|label)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/\s+/g, " ");
const count = (html: string, what: RegExp) => (html.match(what) ?? []).length;

const lock: Lock = { id: 1n, sponsor: "G", name: "Spring", promisedCents: 50_000n, held: 1n, judges: [], needed: 2, lockedAt: 0, decideBy: 1, votes: [], agreedHex: null, agreedAt: null, state: { kind: "locked" } };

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
      expect(text(<JudgeCodePage />)).toContain("with the passkey mark cdcd cdcd cdcd cdcd cdcd will be used again");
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
    expect(out).toContain("Copy my code");
    expect(out).toContain("Send this code to the organizer");
    expect(out).toContain("Score from this same browser on this same device. The secret that seals your scores is only here.");
    expect(out).toContain("Your mark: abab abab abab abab abab");
    expect(out).toContain("Ask the organizer whether they see the same mark next to your name, and send it to another judge you know.");
  });
});

describe("the lock form", () => {
  it("starts with scoring in secret, and says what is public and what stays secret", () => {
    const html = renderToStaticMarkup(<MemoryRouter><LockNewPage /></MemoryRouter>);
    const out = text(<LockNewPage />);
    for (const s of ["How do the judges decide?", "They score in secret", "They sign a list of winners", "Everyone will see each entry's name, address and total, and the prizes.", "How each judge scored stays secret.", "Entries can't be added after the money is locked.", "Entries, one on each line", "Prizes, first place first", "Fewest sheets that may count", "Days to decide", "Dollars promised", "Sheets needed", "Give the event a name first"]) expect(out).toContain(s);
    expect(html).toMatch(/checked=""[^>]*value="secret"|value="secret"[^>]*checked=""/);
    expect(count(html, /class="btn primary"/g)).toBe(1);
    expect(out).not.toMatch(/—/);
  });
  it("shows its fields, the plain summary and one primary button with a reason", () => {
    const html = renderToStaticMarkup(<MemoryRouter><LockNewPage initialMode="list" /></MemoryRouter>);
    const out = text(<LockNewPage initialMode="list" />);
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

const winners: NewEntry[] = [{ label: "Ada", usdCents: 50_000n, destination: { kind: "wallet", address: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1)) } }];
const action = (of: Lock) => <Action lock={of} winners={winners} run={null} mine={null} demoWaits={false} reload={() => {}} />;

describe("a lock the judges have signed", () => {
  const listHex = clasp.listHash(1n, winners);
  const signed: Lock = { ...lock, agreedHex: listHex, agreedAt: 0, votes: [0, 1].map((judge) => ({ judge, listHex, turn: 1, at: 0 })) };

  it("offers an AI agent in a closed part below the two buttons", () => {
    const html = renderToStaticMarkup(<MemoryRouter>{action(signed)}</MemoryRouter>);
    const out = text(action(signed));
    expect(html).toMatch(/<details><summary>Or let an AI agent press Pay<\/summary>/);
    expect(html.indexOf("<details>")).toBeGreaterThan(html.indexOf("for the sponsor, then pay"));
    for (const s of ["can't change the winners or the amounts", "the contract refuses", "This page updates by itself when it has paid.", "Copy the request for your agent"]) expect(out).toContain(s);
    expect(count(html, /class="btn primary"/g)).toBe(1);
  });
  it("doesn't offer it while signatures are missing", () => {
    expect(text(action(lock))).not.toContain("AI agent");
  });
  it("writes a request with the endpoint, the tool and the whole link", () => {
    const out = agentRequest("https://x.test/api/mcp", "https://x.test/lock/1#w=abc");
    for (const s of ["https://x.test/api/mcp", "pay_lock", "https://x.test/lock/1#w=abc"]) expect(out).toContain(s);
    expect(out).not.toMatch(/—/);
  });
});

describe("a paid lock", () => {
  const paid = (held: bigint): Lock => ({ ...lock, held, state: { kind: "paid", runId: 7n } });
  it("can send what is left back to the sponsor, as the second button", () => {
    const html = renderToStaticMarkup(<MemoryRouter>{action(paid(1n))}</MemoryRouter>);
    expect(html).toMatch(/class="btn"[^>]*>Send it back to the sponsor</);
    expect(html).toMatch(/class="btn primary"[^>]*>Open the receipt</);
    expect(count(html, /class="btn primary"/g)).toBe(1);
  });
  it("has no such button when nothing is left", () => {
    expect(text(action(paid(0n)))).not.toContain("Send it back");
  });
});

describe("what nobody can do with a lock", () => {
  it("has six entries, and says what a lock can't prove", () => {
    const html = renderToStaticMarkup(<MemoryRouter><LockIntroPage /></MemoryRouter>);
    const out = text(<LockIntroPage />);
    expect(count(html, /<dt>/g)).toBe(6);
    for (const s of ["It would take all the others who scored, together", "an AI agent too", "The others can finish without a judge who never scores, if enough of them did", "Each judge can check that another one is real", "could hold a payment up", "The other two judges are ours", "What it can't prove", "No outside audit yet"]) expect(out).toContain(s);
    expect(out).not.toMatch(/—/);
  });
});

const secret: Ballot = { entries: ["Solar Ledger", "Market Day"].map((label, i) => ({ label, destination: { kind: "wallet", address: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, i + 1)) } })), prizes: [30_000n, 20_000n], top: 10, keysHex: ["1", "2", "3"].map((k) => k.repeat(1024)), cast: [true, true, false], covered: [false, false, false] };
const inSecret = (cast: string, over: Partial<Lock> = {}, covered = "...") => {
  const flags = (s: string) => [...s].map((c) => c === "x");
  const of = { ...lock, judges: ["Ife", "Bayo", "Ngozi"].map((name, i) => ({ name, keyHex: `04${String(i + 1).repeat(128)}` })), decideBy: Math.floor(Date.now() / 1000) + 3_600, ...over };
  return renderToStaticMarkup(<MemoryRouter><SealedLock lock={of} ballot={{ ...secret, cast: flags(cast), covered: flags(covered) }} reload={() => {}} /></MemoryRouter>);
};
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const past = { decideBy: Math.floor(Date.now() / 1000) - 60 };

describe("a judging in secret, on its page", () => {
  it("says who is still to score, and nothing about any score", () => {
    const out = plain(inSecret("xx."));
    for (const s of ["2 of 3 sheets are in", "Waiting for Ngozi", "First: $300.00. Second: $200.00", "Equal totals share"]) expect(out).toContain(s);
    expect(out).not.toMatch(/Total|Count and pay/);
  });
  it("shows no other judge's mark, because a judge whose seat was taken would pass it on as their own", () => {
    expect(plain(inSecret("..."))).not.toMatch(/(?:[0-9a-f]{4} ){4}[0-9a-f]{4}/);
  });
  it("offers one button when every sheet is in", () => {
    const html = inSecret("xxx");
    expect(count(html, /class="btn primary"/g)).toBe(1);
    expect(plain(html)).toMatch(/There is nothing to choose.*Count and pay/);
  });
  it("shows the judge who scored last what became of their scores, before the count", () => {
    const g = globalThis as unknown as { localStorage?: unknown };
    g.localStorage = { getItem: () => JSON.stringify([{ keyHex: `04${"3".repeat(128)}`, credentialId: "a" }]) };
    try {
      expect(plain(inSecret("xxx"))).toMatch(/Your sheet is in.*3 of 3 sheets are in.*Count and pay/);
    } finally {
      delete g.localStorage;
    }
    expect(plain(inSecret("xxx"))).not.toContain("Your sheet is in");
  });
  it("tells the others what to do when a judge never scored", () => {
    const out = plain(inSecret("xx.", past));
    expect(out).toContain("Ngozi never scored");
    expect(out).toContain("Still needed: Ife and Bayo");
    expect(plain(inSecret("xx.", past, "xx."))).toMatch(/Count and pay.*Ngozi never scored and doesn't count/);
  });
  it("says what happens when one who scored doesn't finish, and leaves nobody out", () => {
    const html = plain(inSecret("xx.", { needed: 1, decideBy: Math.floor(Date.now() / 1000) - 3 * 86_400 }, "x.."));
    expect(html).toMatch(/Still needed: Bayo\. If .* the money can be sent back to the sponsor/);
    expect(html).not.toMatch(/without Bayo|leave out/);
  });
  it("asks a judge before their scores rely on people nobody has checked", () => {
    const g = globalThis as unknown as { localStorage?: unknown };
    const stored = (marks: string[]): Record<string, string> => ({
      "purse.ballot-secrets.v1": JSON.stringify([{ secretHex: "a".repeat(64), keysHex: "1".repeat(1024), passkeyHex: `04${"1".repeat(128)}` }]),
      "purse.checked-judges.v1": JSON.stringify(marks),
    });
    const page = (marks: string[], ago: number) => {
      const store = stored(marks);
      g.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: () => undefined };
      return plain(inSecret("xx.", { decideBy: Math.floor(Date.now() / 1000) - ago }));
    };
    const bayo = keyMark({ keyHex: `04${"2".repeat(128)}`, keysHex: "2".repeat(1024) });
    try {
      expect(page([], 600)).toMatch(/only Bayo stands between the sponsor and your scores.*Go on without Ngozi/);
      // Not before the network's own clock says that every sheet is on record, which this drawing never asked.
      expect(page([], 600)).toMatch(/about two minutes after the deadline/);
      expect(page([bayo], 600)).toMatch(/about two minutes after the deadline/);
      expect(page([bayo], 600)).not.toContain("stands between");
    } finally {
      delete g.localStorage;
    }
  });
  it("says after the winners' week that both ways are open, because in the contract they are", () => {
    const old = { decideBy: Math.floor(Date.now() / 1000) - 8 * 86_400 };
    for (const html of [inSecret("xxx", old), inSecret("xx.", old, "xx.")]) {
      expect(plain(html)).toMatch(/Count and pay.*The winners' week is over.*Send it back to the sponsor/);
      expect(count(html, /class="btn primary"/g)).toBe(1);
    }
    expect(plain(inSecret("xx.", old))).toMatch(/Still needed: Ife and Bayo.*Send it back to the sponsor/);
  });
  it("sends the money back when too few scored", () => {
    const out = plain(inSecret("x..", past));
    expect(out).toContain("Fewer than 2 judges scored");
    expect(out).toContain("Send it back to the sponsor");
  });
  it("never claims more than it proves", () => {
    const out = plain(inSecret("xx."));
    for (const s of ["can't prove the judging was wise", "The judge who scores last could work out", "No outside audit"]) expect(out).toContain(s);
  });
});

describe("the tools on the proof page", () => {
  it("lists all seven and says which one moves money", () => {
    const out = text(<ProofPage />);
    expect(out).toContain("check_address, get_live_rate, get_receipt, verify_receipt, prepare_run, check_lock, pay_lock");
    expect(out).toContain("Six of the seven tools only read.");
    expect(out).toContain("pay_lock moves money, but it can't choose where");
    expect(out).not.toContain("can't sign or pay");
  });
});
