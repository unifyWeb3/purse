import { describe, expect, it } from "vitest";
import type { Ballot, Lock } from "@purse/client/clasp";
import type { Run } from "@purse/client";
import { canLeaveOut, missingJudges, ranking, sealedPhase, sealOf, silentJudges } from "./sealedView";

const DAY = 86_400;
const lock = (over: Partial<Lock> = {}): Lock => ({ id: 101n, sponsor: "G", name: "Finals", promisedCents: 10_000n, held: 1n, judges: [], needed: 2, lockedAt: 0, decideBy: 10 * DAY, votes: [], agreedHex: null, agreedAt: null, state: { kind: "locked" }, ...over });
const ballot = (cast: string, covered = "..."): Ballot => ({ entries: [], prizes: [], top: 10, keysHex: [], cast: [...cast].map((c) => c === "x"), covered: [...covered].map((c) => c === "x"), leftOut: [], leftOutAt: null });

describe("where a judging in secret stands", () => {
  it("waits for every judge until the deadline, and is ready as soon as all have scored", () => {
    expect(sealedPhase(lock(), ballot("xx."), 10 * DAY)).toBe("scoring");
    expect(sealedPhase(lock(), ballot("xxx"), DAY)).toBe("ready");
  });
  it("then goes on without a missing judge, once each of the others has covered for them", () => {
    expect(sealedPhase(lock(), ballot("xx."), 10 * DAY + 1)).toBe("covering");
    expect(sealedPhase(lock(), ballot("xx.", "x.."), 10 * DAY + 1)).toBe("covering");
    expect(sealedPhase(lock(), ballot("xx.", "xx."), 10 * DAY + 1)).toBe("ready");
  });
  it("gives up when too few scored, or a week after the deadline", () => {
    expect(sealedPhase(lock(), ballot("x.."), 10 * DAY + 1)).toBe("failed");
    expect(sealedPhase(lock(), ballot("xxx"), 17 * DAY)).toBe("ready");
    expect(sealedPhase(lock(), ballot("xxx"), 17 * DAY + 1)).toBe("failed");
  });
  it("is over when the contract says so", () => {
    expect(sealedPhase(lock({ state: { kind: "paid", runId: 7n } }), ballot("xxx"), DAY)).toBe("paid");
    expect(sealedPhase(lock({ state: { kind: "returned" } }), ballot("x.."), DAY)).toBe("returned");
  });
  it("names who is missing, and finds an entry's bytes", () => {
    expect(missingJudges(ballot("x.x"))).toEqual([1]);
    expect(sealOf(`${"a".repeat(128)}${"b".repeat(128)}`, 1)).toBe("b".repeat(128));
  });
});

const entry = (address: string, label = address): Ballot["entries"][number] => ({ label, destination: { kind: "wallet", address } });

describe("judges who hold a count up", () => {
  const five = (cast: string, covered: string, leftOutAt: number | null = null): Ballot => ({ ...ballot(cast, covered), leftOutAt });
  it("can be left out two days after the deadline, when enough others are left", () => {
    expect(silentJudges(five("xxxx.", "xx..."))).toEqual([2, 3]);
    expect(canLeaveOut(lock(), five("xxxx.", "xx..."), 12 * DAY)).toBe(false);
    expect(canLeaveOut(lock(), five("xxxx.", "xx..."), 12 * DAY + 1)).toBe(true);
    expect(canLeaveOut(lock(), five("xxxx.", "x...."), 12 * DAY + 1)).toBe(false);
    expect(canLeaveOut(lock(), five("xx...", "xx..."), 12 * DAY + 1)).toBe(false);
  });
  it("start the two days and the week again", () => {
    const again = five("xxx..", "xx...", 13 * DAY);
    expect(canLeaveOut(lock(), again, 15 * DAY)).toBe(false);
    expect(canLeaveOut(lock(), again, 15 * DAY + 1)).toBe(true);
    expect(sealedPhase(lock(), again, 20 * DAY)).toBe("covering");
    expect(sealedPhase(lock(), again, 20 * DAY + 1)).toBe("failed");
  });
});

describe("the ranking", () => {
  it("finds each prize by its address, also when two entries have the same name", () => {
    const run = { entries: [{ label: "Twin", usdCents: 60n, destination: { kind: "wallet", address: "b" } }, { label: "Twin", usdCents: 40n, destination: { kind: "wallet", address: "a" } }] } as unknown as Run;
    expect(ranking([3, 9], [entry("a", "Twin"), entry("b", "Twin")], run).map((p) => [p.entry, p.cents])).toEqual([[1, 60n], [0, 40n]]);
  });
  it("gives equal totals the same place and skips the next", () => {
    const r = ranking([15, 27, 15, 9], ["a", "b", "c", "d"].map((a) => entry(a)), null);
    expect(r.map((p) => [p.entry, p.place, p.shared])).toEqual([[1, 1, false], [0, 2, true], [2, 2, true], [3, 4, false]]);
  });
});
