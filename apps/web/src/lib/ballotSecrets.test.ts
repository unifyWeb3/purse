import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keepSheet, makeBallotKeys, mayTakeOut, secretFor } from "./ballotSecrets";
import { rememberChecked, wasChecked } from "./checkedJudges";

const g = globalThis as unknown as { localStorage?: unknown };
let full = false;
beforeEach(() => {
  const kept = new Map<string, string>();
  full = false;
  g.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error("full");
      kept.set(k, v);
    },
  };
});
afterEach(() => {
  delete g.localStorage;
});
const PASSKEY = `04${"ab".repeat(64)}`;

describe("a sealed sheet", () => {
  const sheet = (scores: number[]) => ({ lockId: "7", sheetHex: scores.join(""), scores });
  it("is the first one, also when a second tab sealed something else", () => {
    const { keysHex } = makeBallotKeys(PASSKEY);
    expect(keepSheet(keysHex, sheet([9, 4])).scores).toEqual([9, 4]);
    expect(keepSheet(keysHex, sheet([1, 1])).scores).toEqual([9, 4]);
    expect(secretFor(keysHex)?.sheet?.scores).toEqual([9, 4]);
  });
  it("isn't handed out when the browser can't keep it", () => {
    const { keysHex } = makeBallotKeys(PASSKEY);
    full = true;
    expect(() => keepSheet(keysHex, sheet([9, 4]))).toThrow();
    full = false;
    expect(() => keepSheet("00", sheet([9, 4]))).toThrow();
  });
});

describe("taking missing judges out of a sheet", () => {
  it("is allowed for one set of judges, and for the same ones again after a reload", () => {
    const { keysHex } = makeBallotKeys(PASSKEY);
    expect(mayTakeOut(keysHex, [3])).toBe(true);
    expect(mayTakeOut(keysHex, [3])).toBe(true);
    // The difference between a cover for [3] and one for [2, 3] is the mask shared with judge 2.
    expect(mayTakeOut(keysHex, [2, 3])).toBe(false);
    expect(mayTakeOut(keysHex, [3])).toBe(true);
  });
  it("doesn't disturb the sheet that is kept, and is remembered for each secret", () => {
    const [a, b] = [makeBallotKeys(PASSKEY), makeBallotKeys(PASSKEY)];
    keepSheet(a.keysHex, { lockId: "7", sheetHex: "00", scores: [1] });
    expect(mayTakeOut(a.keysHex, [0])).toBe(true);
    expect(secretFor(a.keysHex)?.sheet?.lockId).toBe("7");
    expect(mayTakeOut(b.keysHex, [1])).toBe(true);
  });
  it("is refused when the device can't write it down or doesn't know the secret", () => {
    const { keysHex } = makeBallotKeys(PASSKEY);
    full = true;
    expect(() => mayTakeOut(keysHex, [1])).toThrow();
    full = false;
    expect(mayTakeOut("00", [1])).toBe(false);
  });
});

describe("judges somebody has checked", () => {
  it("are remembered by their mark", () => {
    expect(wasChecked("1111 2222")).toBe(false);
    rememberChecked("1111 2222");
    rememberChecked("3333 4444");
    expect([wasChecked("1111 2222"), wasChecked("3333 4444"), wasChecked("5555")]).toEqual([true, true, false]);
  });
  it("are asked for again when the browser keeps nothing", () => {
    full = true;
    expect(() => rememberChecked("1111")).not.toThrow();
    expect(wasChecked("1111")).toBe(false);
  });
});
