import { describe, expect, it, vi } from "vitest";
import type { NewEntry, Run } from "@purse/client";
import { findCreatedRun, waitForEffect } from "./settle";

const fast = { everyMs: 1 };

describe("waitForEffect", () => {
  it("returns the effect when it shows up late", async () => {
    const look = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("rpc down")).mockResolvedValue("paid");
    expect(await waitForEffect(look, { ...fast, deadline: Date.now() + 1_000 })).toBe("paid");
  });

  it("says it didn't happen only after a successful look past the deadline", async () => {
    const look = vi.fn().mockRejectedValueOnce(new Error("rpc down")).mockRejectedValueOnce(new Error("rpc down")).mockResolvedValue(null);
    expect(await waitForEffect(look, { ...fast, deadline: Date.now() - 1 })).toBeNull();
    expect(look).toHaveBeenCalledTimes(3);
  });

  it("stops when the page is left", async () => {
    const look = vi.fn().mockResolvedValue(null);
    expect(await waitForEffect(look, { ...fast, stop: () => true })).toBeNull();
    expect(look).toHaveBeenCalledTimes(1);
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
