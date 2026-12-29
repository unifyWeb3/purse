import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_LOCK_ID } from "@purse/client/clasp";
import { localLocks, rememberLock } from "./localLocks";

const id = (n: number) => String(FIRST_LOCK_ID + BigInt(n));
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

const scored = (lockId: string) => {
  store.set("purse.ballot-secrets.v1", JSON.stringify([{ secretHex: "a".repeat(64), keysHex: "b".repeat(128), passkeyHex: "04", sheet: { lockId, sheetHex: "", scores: [] } }]));
};

describe("local locks", () => {
  it("keeps each lock once, newest number first", () => {
    rememberLock(id(1), "judge");
    rememberLock(BigInt(id(2)), "sponsor");
    rememberLock(id(1), "judge");
    expect(localLocks()).toEqual([{ id: id(2), role: "sponsor" }, { id: id(1), role: "judge" }]);
  });

  it("still knows who made a lock after they score in it", () => {
    rememberLock(id(1), "sponsor");
    rememberLock(id(1), "judge");
    expect(localLocks()).toEqual([{ id: id(1), role: "sponsor" }]);
  });

  it("is filed under the lock contract", () => {
    rememberLock(id(1), "judge");
    expect([...store.keys()]).toEqual([expect.stringMatching(/^purse\.locks\.v1\.C[A-Z2-7]{55}$/)]);
  });

  it("keeps at most 50", () => {
    for (let i = 0; i < 60; i++) rememberLock(id(i), "judge");
    expect(localLocks()).toHaveLength(50);
    expect(localLocks()[0].id).toBe(id(59));
  });

  it("counts a seat this device scored from, but not one on the old contract", () => {
    scored(id(3));
    expect(localLocks()).toEqual([{ id: id(3), role: "judge" }]);
    scored("1");
    expect(localLocks()).toEqual([]);
  });

  it("reads broken storage as empty and writes over it", () => {
    for (const k of ["{", '"x"', '[null,{"id":"abc","role":"judge"}]']) {
      store.clear();
      rememberLock(id(1), "judge");
      const key = [...store.keys()][0];
      store.set(key, k);
      expect(localLocks()).toEqual([]);
    }
    rememberLock(id(2), "judge");
    expect(localLocks()).toHaveLength(1);
  });

  it("does nothing when there is no storage", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(() => rememberLock(id(1), "judge")).not.toThrow();
    expect(localLocks()).toEqual([]);
  });
});
