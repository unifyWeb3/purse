import { afterEach, describe, expect, it, vi } from "vitest";
import { claimLinkFor } from "./claimLinks";
import * as api from "./demoApi";
import { demoDraft, demoOpened, startDemo } from "./demoStart";

const saved = (runId: bigint) => ({ runId, claimIndex: 2, claimLink: `/c/${runId}/2#S`, createTxHash: "ab".repeat(32) });
afterEach(() => {
  demoOpened();
  vi.restoreAllMocks();
});

describe("starting the demo", () => {
  // A visitor who found the wait too long left, came back and pressed again: two runs, and a longer line for everyone.
  it("gives someone who comes back the run that is already being saved", async () => {
    const create = vi.spyOn(api, "createDemoRun").mockResolvedValue(saved(7n));
    const [first, second] = [startDemo(), startDemo()];
    expect(await first).toBe(7n);
    expect(await second).toBe(7n);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("starts a new run once the last one has been opened, or has failed", async () => {
    const create = vi.spyOn(api, "createDemoRun").mockResolvedValueOnce(saved(7n)).mockRejectedValueOnce(new Error("busy")).mockResolvedValueOnce(saved(8n));
    await startDemo();
    demoOpened();
    await expect(startDemo()).rejects.toThrow("busy");
    expect(await startDemo()).toBe(8n);
    expect(create).toHaveBeenCalledTimes(3);
  });
});

describe("the demo before it is saved", () => {
  it("is the list the server saves, marked as not on the network", () => {
    const draft = demoDraft(1_798_318_800)!;
    expect(draft.entries.map((e) => [e.label, e.usdCents, e.status])).toEqual([["Ada O.", 5000n, "pending"], ["Chidi E.", 2000n, "pending"], ["Lagos student", 3000n, "pending"], ["Tomi A.", 2000n, "pending"]]);
    expect(draft).toMatchObject({ id: 0n, createdAt: 0, totalUsdCents: 12_000n, receipts: [] });
    expect(claimLinkFor(0n, draft.entries[2])).toBeNull();
  });
});
