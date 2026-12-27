import { describe, expect, it, vi } from "vitest";
import type { NewEntry, Run } from "@purse/client";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { findCreatedRun, hasExpired, waitForEffect } from "./settle";
import { expiryOf } from "./wallet";

const fast = { everyMs: 1 };

describe("waitForEffect", () => {
  const no = async () => false;
  const yes = async () => true;

  it("returns the effect when it shows up late", async () => {
    const look = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("rpc down")).mockResolvedValue("paid");
    expect(await waitForEffect(look, no, fast)).toBe("paid");
  });

  it("prefers a late effect over giving up", async () => {
    expect(await waitForEffect(async () => "paid", yes, fast)).toBe("paid");
  });

  it("says it didn't happen only after a look that worked, made after the transaction expired", async () => {
    const look = vi.fn().mockRejectedValueOnce(new Error("rpc down")).mockResolvedValue(null);
    const expired = vi.fn().mockRejectedValueOnce(new Error("rpc down")).mockResolvedValueOnce(false).mockResolvedValue(true);
    expect(await waitForEffect(look, expired, fast)).toBeNull();
    // no clock; not expired and no look; expired and a look
    expect([expired.mock.calls.length, look.mock.calls.length]).toEqual([3, 2]);
  });

  it("stops when the page is left", async () => {
    const look = vi.fn().mockResolvedValue(null);
    expect(await waitForEffect(look, no, { ...fast, stop: () => true })).toBeNull();
    expect(look).toHaveBeenCalledTimes(1);
  });
});

describe("hasExpired", () => {
  // Regression: the SDK sets the limit from the visitor's clock. Ten minutes fast makes a
  // transaction valid for fifteen, and the page used to say "safe to do again" after six.
  it("goes by the network's clock, however wrong the visitor's is", async () => {
    const network = 1_798_000_000;
    vi.useFakeTimers({ now: (network + 600) * 1000 });
    const key = Keypair.random();
    const tx = new TransactionBuilder(new Account(key.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(Operation.bumpSequence({ bumpTo: "2" })).setTimeout(300).build();
    tx.sign(key);
    vi.useRealTimers();
    const until = expiryOf(tx.toXDR(), Networks.TESTNET);
    expect(until).toBe(network + 900);
    expect(await hasExpired(until, async () => network + 400)).toBe(false);
    expect(await hasExpired(until, async () => network + 901)).toBe(false); // another node may be behind
    expect(await hasExpired(until, async () => network + 931)).toBe(true);
  });

  it("never expires a transaction without a limit", async () => {
    expect(await hasExpired(null, async () => Number.MAX_SAFE_INTEGER)).toBe(false);
  });
});

describe("findCreatedRun", () => {
  const key = "ab".repeat(32);
  const entries: NewEntry[] = [{ label: "A", usdCents: 100n, destination: { kind: "claim", pubkeyHex: key }, deadline: 9 }];
  const run = (id: bigint, over: Partial<Run> = {}) => ({ id, organizer: "GME", name: "Prizes", entries: entries.map((e, index) => ({ ...e, index })), ...over }) as unknown as Run;
  const chain = (runs: Run[]) => ({ getConfig: async () => ({ nextRunId: 1000n + BigInt(runs.length) }), getRun: async (id: bigint) => runs[Number(id - 1000n)] ?? null });

  it("finds this organizer's run and not a lookalike", async () => {
    const other = run(1001n, { entries: [{ ...run(0n).entries[0], destination: { kind: "claim", pubkeyHex: "cd".repeat(32) } }] });
    const runs = [run(1000n, { organizer: "GYOU" }), other, run(1002n)];
    expect(await findCreatedRun(chain(runs), 1000n, "GME", "Prizes", entries)).toBe(1002n);
  });

  it("does not return a run made before this attempt", async () => {
    expect(await findCreatedRun(chain([run(1000n)]), 1001n, "GME", "Prizes", entries)).toBeNull();
  });
});
