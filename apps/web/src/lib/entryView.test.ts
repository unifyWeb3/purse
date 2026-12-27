import { describe, expect, it } from "vitest";
import type { Entry, EntryStatus, Run } from "@purse/client";
import { runStatus } from "./entryView";

const run = (statuses: EntryStatus[], rounds: number, refusals = 0) =>
  ({
    entries: statuses.map((status, index) => ({ index, status }) as Entry),
    receipts: Array(rounds).fill({ payouts: [] }),
    refusals: Array(refusals).fill({}),
  }) as unknown as Run;

describe("runStatus", () => {
  it("says Paid only when nothing is outstanding", () => {
    expect(runStatus(run(["paid", "claimed"], 1))).toEqual({ label: "Paid", tone: "ok" });
  });

  it("never says a run is simply paid while a prize waits for its winner", () => {
    expect(runStatus(run(["held"], 1))).toEqual({ label: "Paid, 1 waiting to be claimed", tone: "accent" });
    expect(runStatus(run(["paid", "held", "held"], 1)).label).toBe("Paid, 2 waiting to be claimed");
  });

  it("names both what is unpaid and what is unclaimed in a part-paid run", () => {
    expect(runStatus(run(["paid", "pending", "held"], 1))).toEqual({ label: "Part paid, 1 not paid yet, 1 waiting to be claimed", tone: "warn" });
  });

  it("says when a prize went back to the organizer", () => {
    expect(runStatus(run(["paid", "reclaimed"], 1)).label).toBe("Paid, 1 returned");
  });

  it("tells an unpaid run from a refused one", () => {
    expect(runStatus(run(["pending"], 0)).label).toBe("Not paid yet");
    expect(runStatus(run(["pending"], 0, 1)).label).toBe("Refused, nobody paid");
  });
});
