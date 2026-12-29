import { describe, expect, it } from "vitest";
import { encodeMuxedAddress } from "@purse/client";
import { Keypair } from "@stellar/stellar-sdk";
import { readLockList, totalProblem } from "./lockWinners";

const A = Keypair.random().publicKey();
const B = Keypair.random().publicKey();
const list = (...rows: string[]) => `label,usd,address\n${rows.join("\n")}`;

describe("the list a lock may pay", () => {
  it("accepts a list that adds up to exactly the promise", () => {
    const r = readLockList(list(`Ada,300.00,${A}`, `Zainab,200.00,${B}`), 50_000n);
    expect(r.ok && r.entries).toEqual([
      { label: "Ada", usdCents: 30_000n, destination: { kind: "wallet", address: A } },
      { label: "Zainab", usdCents: 20_000n, destination: { kind: "wallet", address: B } },
    ]);
  });

  it("says how much is missing, and how much is too much", () => {
    const short = readLockList(list(`Ada,300.00,${A}`), 50_000n);
    expect(short.ok && short.entries).toBeNull();
    expect(short.ok && totalProblem(short.difference)).toBe("The prizes are $200.00 short of the locked total. Add that to a winner or add a winner");
    const over = readLockList(list(`Ada,600.50,${A}`), 50_000n);
    expect(over.ok && totalProblem(over.difference)).toMatch(/\$100\.50 over/);
    expect(totalProblem(0n)).toBeNull();
  });

  it("refuses a winner without an address, because a lock has no claim links", () => {
    const r = readLockList(list(`Ada,300.00,${A}`, "Zainab,200.00,"), 50_000n);
    expect(r.ok && r.entries).toBeNull();
    expect(r.ok && r.rows[1].problem).toMatch(/Winner 2 has no address.*claim links/);
  });

  it("marks a wrong address or amount on its own row", () => {
    const r = readLockList(list(`Ada,300.00,GABC`, `Zainab,200.555,${B}`), 50_000n);
    expect(r.ok && r.entries).toBeNull();
    expect(r.ok && r.rows[0].problem).toMatch(/mistake/);
    expect(r.ok && r.rows[1].problem).toMatch(/2 decimal places/);
  });

  it("takes a muxed address", () => {
    const muxed = encodeMuxedAddress(A, 7n);
    const r = readLockList(list(`Ada,500.00,${muxed}`), 50_000n);
    expect(r.ok && r.entries?.[0].destination.kind).toBe("muxed");
  });

  it("allows 20 winners and no more", () => {
    const make = (n: number) => list(...Array.from({ length: n }, (_, i) => `W${i},1.00,${Keypair.random().publicKey()}`));
    expect(readLockList(make(20), 2_000n).ok && (readLockList(make(20), 2_000n) as { entries: unknown }).entries).not.toBeNull();
    const twentyOne = readLockList(make(21), 2_100n);
    expect(twentyOne.ok && twentyOne.entries).toBeNull();
    expect(twentyOne.ok && twentyOne.rows).toHaveLength(21);
  });

  it("passes on the reader's own errors", () => {
    expect(readLockList("Ada,300.00", 100n)).toMatchObject({ ok: false });
    expect(readLockList("", 100n)).toMatchObject({ ok: false });
  });
});
