import { describe, expect, it } from "vitest";
import { UnexpectedAuthorizationError, TransactionFailedError } from "@purse/client";
import { quoteStroops } from "./format";
import { encodeJudgeCode } from "./judgeCode";
import { decideByFor, eventNameProblem, forgetLock, lockBlocker, lockEnd, lockProblem, sendUnlessPending, lockStroops, majority, neededSignatures, parseDays, pendingLock, readJudgeLines, rememberLock, type LockFacts } from "./lockForm";

const key = (n: number) => `04${n.toString(16).padStart(2, "0").repeat(64)}`;
const code = (name: string, n: number) => encodeJudgeCode({ name, keyHex: key(n) });

describe("the event name", () => {
  it("takes 1 to 64 bytes and nothing hidden", () => {
    expect(eventNameProblem("")).toMatch(/name/);
    expect(eventNameProblem("a".repeat(64))).toBeNull();
    expect(eventNameProblem("a".repeat(65))).toMatch(/64 bytes/);
    expect(eventNameProblem("é".repeat(33))).toMatch(/64 bytes/);
    expect(eventNameProblem("A\nB")).not.toBeNull();
  });
});

describe("pasted judge codes", () => {
  it("adds good codes in order and names every line that can't be added", () => {
    const text = [code("Ife", 1), "", "not a code", code("Bayo", 2), code("Ife again", 1), `${code("Zed", 3).slice(0, -4)}`].join("\n");
    const { added, problems } = readJudgeLines(text, []);
    expect(added.map((j) => j.name)).toEqual(["Ife", "Bayo"]);
    expect(problems.map((p) => p.line)).toEqual([3, 5, 6]);
    expect(problems[0].message).toMatch(/doesn't look like a judge code/);
    expect(problems[1].message).toBe("This is the same passkey as Ife. Each judge needs their own");
    expect(problems[2].message).toMatch(/damaged/);
  });

  it("sees a judge who is already in the list", () => {
    const { added, problems } = readJudgeLines(code("Ife", 1), [{ name: "Ife", keyHex: key(1) }]);
    expect(added).toEqual([]);
    expect(problems).toHaveLength(1);
  });

  it("refuses a second judge with a name that reads the same", () => {
    const first = [{ name: "Ife Adeyemi", keyHex: key(1) }];
    for (const name of ["Ife Adeyemi", "ife  ADEYEMI", "Ｉfe\u00a0Adeyemi"]) {
      const { added, problems } = readJudgeLines(code(name, 2), first);
      expect(added).toEqual([]);
      expect(problems[0].message).toMatch(/already called Ife Adeyemi/);
    }
    expect(readJudgeLines([code("Bayo", 3), code("BAYO", 4)].join("\n"), first).added).toHaveLength(1);
  });

  it("stops at nine judges and says so", () => {
    const text = Array.from({ length: 10 }, (_, i) => code(`J${i}`, i + 1)).join("\r\n");
    const { added, problems } = readJudgeLines(text, []);
    expect(added).toHaveLength(9);
    expect(problems).toEqual([expect.objectContaining({ line: 10, message: "A lock has at most 9 judges" })]);
  });
});

describe("how many must sign", () => {
  it("is a majority unless the organizer chose, and the choice must fit", () => {
    expect([1, 2, 3, 4, 5, 9].map(majority)).toEqual([1, 2, 2, 3, 3, 5]);
    expect(neededSignatures(null, 3)).toBe(2);
    expect(neededSignatures(3, 3)).toBe(3);
    expect(neededSignatures(3, 2)).toBe(2); // a judge was removed
    expect(neededSignatures(0, 2)).toBe(2);
  });
});

describe("days to decide", () => {
  it("takes whole days from 1 to 150", () => {
    expect(parseDays("14")).toEqual({ ok: true, days: 14 });
    expect(parseDays(" 150 ")).toEqual({ ok: true, days: 150 });
    for (const bad of ["0", "151", "", "1.5", "-3", "ten", "1e2"]) expect(parseDays(bad).ok).toBe(false);
  });

  it("never asks the contract for more than 150 days", () => {
    expect(decideByFor(14, 1_000)).toBe(1_000 + 14 * 86_400);
    expect(decideByFor(150, 1_000)).toBeLessThan(1_000 + 150 * 86_400);
  });
});

describe("XLM to lock", () => {
  it("is the live amount plus 20%, rounded up, never less than the promise needs", () => {
    const price = 1_234_567_890_123n;
    const now = quoteStroops(5_000_00n, price);
    const lock = lockStroops(5_000_00n, price);
    expect(lock).toBeGreaterThanOrEqual((now * 12n) / 10n);
    expect(lock).toBeLessThanOrEqual((now * 12n) / 10n + 1n);
    // Whatever the rounding, the cushion is never below 20%, and never a whole stroop more than that.
    for (const price of [3n * 10n ** 13n, 7n * 10n ** 13n, 13n * 10n ** 13n]) {
      const q = quoteStroops(123n, price);
      const l = lockStroops(123n, price);
      expect(l * 100n).toBeGreaterThanOrEqual(q * 120n);
      expect((l - 1n) * 100n).toBeLessThan(q * 120n);
    }
  });
});

const ready: LockFacts = { working: false, unknown: false, nameProblem: null, cents: 100n, judges: 3, daysOk: true, hasPrice: true, hasWallet: true, spendable: 10n ** 12n, stroops: 10n ** 9n };
describe("why the Lock button waits", () => {
  it("says the first thing missing, and nothing when ready", () => {
    expect(lockBlocker(ready)).toBeNull();
    expect(lockBlocker({ ...ready, nameProblem: "x" })).toMatch(/name/);
    expect(lockBlocker({ ...ready, cents: null })).toMatch(/prizes in total/);
    expect(lockBlocker({ ...ready, judges: 0 })).toMatch(/judge/);
    expect(lockBlocker({ ...ready, daysOk: false })).toMatch(/days/);
    expect(lockBlocker({ ...ready, hasPrice: false })).toMatch(/no price it trusts/);
    expect(lockBlocker({ ...ready, hasWallet: false })).toMatch(/Connect a wallet/);
    expect(lockBlocker({ ...ready, spendable: 5n })).toMatch(/can spend/);
    expect(lockBlocker({ ...ready, spendable: null })).toBeNull(); // unknown is not zero
    expect(lockBlocker({ ...ready, unknown: true })).toMatch(/may still go through/);
    expect(lockBlocker({ ...ready, working: true })).toMatch(/Locking/);
  });
});

describe("a lock that didn't finish", () => {
  it("after signing, only a refusal by the network is a failure", () => {
    expect(lockProblem(new TransactionFailedError("ab".repeat(32)), true).kind).toBe("failed");
    const unknown = lockProblem(new Error("timeout waiting for the network"), true);
    expect(unknown.kind).toBe("unknown");
    expect(unknown.message).toMatch(/may still go through, so don't lock again/);
  });

  it("before signing, it says nothing was sent", () => {
    expect(lockProblem(new Error("User declined access"), false)).toMatchObject({ kind: "cancelled" });
    expect(lockProblem(new Error("account not found"), false)).toMatchObject({ kind: "not-sent", topUp: true });
    expect(lockProblem(new UnexpectedAuthorizationError("x"), false).message).toMatch(/Nothing was sent/);
    expect(lockProblem(new Error("???"), false).message).toMatch(/nothing was sent/);
  });
});

describe("how a signed lock ended", () => {
  it("is unknown, not failed, when the network says success but gives no number", () => {
    expect(lockEnd({ status: "success", value: 7n })).toEqual({ kind: "open", id: 7n });
    expect(lockEnd({ status: "success", value: null })).toEqual({ kind: "maybe" });
    expect(lockEnd({ status: "failed" })).toMatchObject({ kind: "problem", message: expect.stringMatching(/no money moved/) });
    expect(lockBlocker({ ...ready, unknown: true, maybeLocked: true })).toMatch(/may already be locked/);
  });
});

function withStorage(run: (store: Map<string, string>) => void | Promise<void>) {
  const store = new Map<string, string>();
  const g = globalThis as unknown as { localStorage?: unknown };
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  return Promise.resolve(run(store)).finally(() => delete g.localStorage);
}

describe("a signed lock kept across a reload", () => {
  it("keeps every pending lock, and reads one kept the old way", () =>
    withStorage((store) => {
      store.set("purse.pending-lock.v1", JSON.stringify({ hash: "ab".repeat(32), validUntil: 1 }));
      rememberLock({ hash: "cd".repeat(32), validUntil: 2 });
      forgetLock("cd".repeat(32));
      expect(pendingLock()?.hash).toBe("ab".repeat(32));
      rememberLock({ hash: "cd".repeat(32), validUntil: 2 });
      forgetLock("ab".repeat(32));
      expect(pendingLock()?.hash).toBe("cd".repeat(32));
    }));

  it("is waited for instead of sending a second one, even if another tab signed it just now", () =>
    withStorage(async () => {
      const calls: string[] = [];
      const go = () => sendUnlessPending(async (tx) => void calls.push(`follow ${tx.hash.slice(0, 2)}`), async () => void calls.push("send"));
      await go();
      rememberLock({ hash: "ef".repeat(32), validUntil: 3 });
      await go();
      expect(calls).toEqual(["send", "follow ef"]);
    }));

  it("is remembered, read back and forgotten, from public data only", () => {
    const store = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: unknown };
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
    try {
      expect(pendingLock()).toBeNull();
      rememberLock({ hash: "ab".repeat(32), validUntil: 123 });
      expect(pendingLock()).toEqual({ hash: "ab".repeat(32), validUntil: 123 });
      forgetLock("cd".repeat(32));
      expect(pendingLock()).not.toBeNull();
      forgetLock("ab".repeat(32));
      expect(pendingLock()).toBeNull();
      store.set("purse.pending-lock.v1", '{"hash":"zz","validUntil":1}');
      expect(pendingLock()).toBeNull();
    } finally {
      delete g.localStorage;
    }
  });
});
