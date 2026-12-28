import { describe, expect, it } from "vitest";
import type { Entry } from "@purse/client";
import { announcement, isOnScreen, paymentPhase, readyLine, resultHeadline, rowPhase } from "./payRows";

const e = (index: number, label: string, usd: bigint, status: Entry["status"] = "pending"): Entry => ({ index, label, usdCents: usd, destination: { kind: "wallet", address: "G" }, deadline: 0, status, stroops: 0n, claimedAt: 0, claimTo: null });
const ok = { status: "ready", code: "wallet_exists", headline: "Ready", detail: "" } as const;

describe("the line beside the pay button", () => {
  it("says everything is ready only when nobody is left out", () => {
    expect(readyLine([e(0, "Ada O.", 5000n)], [], [])).toBe("Everything is ready.");
  });
  it("names who is blocked", () => {
    const line = readyLine([e(0, "A", 5000n), e(1, "B", 5000n)], [e(2, "Chidi E.", 2000n)], []);
    expect(line).toBe("Ready: 2 winners, $100.00. 1 blocked: Chidi E., $20.00.");
  });
  it("names who could not be checked", () => {
    expect(readyLine([e(0, "A", 1000n)], [], [e(1, "B", 500n)])).toMatch(/1 could not be checked: B, \$5\.00/);
  });
});

describe("a winner's row", () => {
  const base = { entry: { status: "pending" as const }, inRound: true, claim: false };
  it("follows the check before payment", () => {
    expect(rowPhase({ ...base, check: undefined, payment: "idle" })).toBe("checking");
    expect(rowPhase({ ...base, check: ok, payment: "idle" })).toBe("ready");
    expect(rowPhase({ ...base, check: ok, claim: true, payment: "idle" })).toBe("claim");
    expect(rowPhase({ ...base, check: { status: "blocked", code: "account_not_found", headline: "", detail: "" }, payment: "idle" })).toBe("blocked");
    expect(rowPhase({ ...base, check: { status: "error", code: "network", headline: "", detail: "" }, payment: "idle" })).toBe("unchecked");
  });
  it("moves every winner of the payment together, and leaves the others alone", () => {
    expect(rowPhase({ ...base, check: ok, payment: "paying" })).toBe("paying");
    expect(rowPhase({ ...base, check: ok, payment: "confirming" })).toBe("confirming");
    expect(rowPhase({ ...base, inRound: false, check: { status: "blocked", code: "account_not_found", headline: "", detail: "" }, payment: "confirming" })).toBe("blocked");
  });
  it("shows what the contract recorded once it did", () => {
    expect(rowPhase({ ...base, entry: { status: "paid" }, check: undefined, payment: "idle" })).toBe("paid");
    expect(rowPhase({ ...base, entry: { status: "held" }, check: undefined, payment: "idle" })).toBe("held");
  });
});

describe("the payment's phase", () => {
  it("is paying until the wallet has signed, then confirming", () => {
    expect(paymentPhase({ paying: false, signed: false, slow: false })).toBe("idle");
    expect(paymentPhase({ paying: true, signed: false, slow: false })).toBe("paying");
    expect(paymentPhase({ paying: true, signed: true, slow: false })).toBe("confirming");
    expect(paymentPhase({ paying: true, signed: false, slow: true })).toBe("confirming");
  });
});

describe("what a screen reader is told", () => {
  const s = { round: 3, checking: 0, demo: false, text: "Everything is ready." };
  it("is one line for each state", () => {
    expect(announcement({ ...s, phase: "paying" })).toBe("Paying 3 winners. Waiting for your wallet.");
    expect(announcement({ ...s, phase: "paying", demo: true })).toMatch(/network/);
    expect(announcement({ ...s, phase: "confirming" })).toMatch(/Confirming/);
    expect(announcement({ ...s, phase: "idle", checking: 2 })).toBe("Checking 2 addresses.");
    expect(announcement({ ...s, phase: "idle" })).toBe("Everything is ready.");
  });
});

describe("the result", () => {
  const said = (...entries: Entry[]) => resultHeadline({ entries });

  it("says what was paid and what is still to pay", () => {
    expect(said(e(0, "A", 5000n, "paid"), e(1, "B", 5000n, "paid"), e(3, "Chidi E.", 2000n))).toEqual({ title: "Paid $100.00 to 2 winners", rest: "$20.00 still to pay: Chidi E." });
    expect(said(e(0, "A", 5000n, "paid"), e(1, "B", 3000n, "claimed"))).toEqual({ title: "Paid $80.00 to 2 winners", rest: null });
  });

  // It used to say "Paid $100.00 to 3 winners" while $30.00 of it still waited in the contract.
  it("doesn't call a prize paid that its winner hasn't claimed", () => {
    expect(said(e(0, "A", 5000n, "paid"), e(1, "B", 2000n, "paid"), e(2, "C", 3000n, "held")).title).toBe("Paid $70.00 to 2 winners, $30.00 waits for 1 more");
    expect(said(e(0, "A", 5000n, "held"), e(1, "B", 2000n, "held")).title).toBe("$70.00 waits for 2 winners to claim");
  });
});

describe("whether the run on screen holds a payment yet", () => {
  const before = { entries: [e(0, "A", 5000n), e(1, "B", 5000n), e(2, "C", 2000n)] };
  const after = { entries: [e(0, "A", 5000n, "paid"), e(1, "B", 5000n, "held"), e(2, "C", 2000n)] };

  // The result page used to open on the old run: "Payment confirmed", and four winners still to be paid.
  it("isn't said to before every winner in it has changed", () => {
    expect(isOnScreen(before, [0, 1])).toBe(false);
    expect(isOnScreen({ entries: [after.entries[0], before.entries[1], before.entries[2]] }, [0, 1])).toBe(false);
    expect(isOnScreen(after, [0, 1])).toBe(true);
  });
});
