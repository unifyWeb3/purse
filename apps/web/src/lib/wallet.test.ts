import { describe, expect, it } from "vitest";
import { AmountMovedError, FeeTooHighError, TransactionFailedError, UnexpectedAuthorizationError } from "@purse/client";
import { describeSendProblem } from "./wallet";

const kind = (message: string, signed: boolean) => describeSendProblem(new Error(message), signed, "run").kind;

describe("describeSendProblem", () => {
  // Regression: this SDK error contains "Close", and used to be shown as "signing was cancelled",
  // so the organizer saved the same run twice.
  const pending = 'Waited 300 seconds for transaction to complete, but it did not. Returning anyway. {"status":"NOT_FOUND","latestLedgerCloseTime":1798318800}';

  it("never calls a signed, unconfirmed transaction cancelled or failed", () => {
    for (const text of [pending, "fetch failed", "request aborted", "Account not found", "connection closed"]) expect(kind(text, true), text).toBe("unknown");
    expect(describeSendProblem(new Error(pending), true, "run").message).toMatch(/may still go through/);
  });

  it("says failed only when the network certainly refused it", () => {
    expect(describeSendProblem(new TransactionFailedError("ab"), true, "payment").kind).toBe("failed");
  });

  it("tells the reasons apart before anything is signed", () => {
    expect(kind("User declined access", false)).toBe("cancelled");
    expect(kind("The modal was closed", false)).toBe("cancelled");
    expect(kind("Account not found: GABC", false)).toBe("no-account");
    expect(kind("HostError: balance is not sufficient to spend", false)).toBe("low-balance");
    expect(kind("fetch failed", false)).toBe("not-sent");
    expect(kind(pending, false)).toBe("not-sent");
  });

  it("says why Purse itself stopped a payment before the wallet opened", () => {
    expect(describeSendProblem(new AmountMovedError(1n), false, "payment")).toMatchObject({ kind: "not-sent", message: expect.stringMatching(/price moved.*wasn't sent/) });
    expect(describeSendProblem(new FeeTooHighError(300_000_000n), false, "run")).toMatchObject({ kind: "not-sent", message: expect.stringMatching(/up to 30\.00 XLM in fees for this run.*Try again later/) });
    expect(describeSendProblem(new UnexpectedAuthorizationError("x"), false, "payment")).toMatchObject({ kind: "not-sent", message: expect.stringMatching(/stopped this payment before your wallet saw it/) });
  });

  // Regression: paying a run that another tab had already paid said "nothing was paid".
  it("speaks only about this attempt, never about the run", () => {
    const already = new Error("HostError: entry not pending");
    for (const signed of [false, true]) {
      for (const e of [already, new TransactionFailedError("ab"), new Error("Account not found"), new Error("balance is not sufficient"), new Error("declined")]) {
        expect(describeSendProblem(e, signed, "payment").message).not.toMatch(/nothing was|nobody|not paid/i);
      }
    }
  });
});
