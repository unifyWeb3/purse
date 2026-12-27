import { describe, expect, it } from "vitest";
import type { Entry } from "@purse/client";
import { checksKey } from "./useChecks";

const entry = (index: number, over: Partial<Entry>) => ({ index, status: "pending", deadline: 0, destination: { kind: "wallet", address: "GA" }, ...over }) as Entry;
const key = (...entries: Entry[]) => checksKey({ id: 1n, entries });

describe("when addresses are checked again", () => {
  const blocked = entry(1, {});

  // The page reads the run every few seconds. A check in between empties the row and closes its open form.
  it("not when another winner claims a prize", () => {
    const claim = { destination: { kind: "claim" as const, pubkeyHex: "ab" } };
    expect(key(entry(0, { ...claim, status: "claimed" }), blocked)).toBe(key(entry(0, { ...claim, status: "held" }), blocked));
  });

  it("when an address changes, or a payment leaves fewer to pay", () => {
    expect(key(entry(1, { destination: { kind: "wallet", address: "GB" } }))).not.toBe(key(blocked));
    expect(key(entry(0, {}), blocked)).not.toBe(key(entry(0, { status: "paid" }), blocked));
  });
});
