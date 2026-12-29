import { describe, expect, it } from "vitest";
import type { Entry } from "@purse/client";
import { lockStatus, prizeSums } from "./homeTotals";

const run = (...prizes: [Entry["status"], bigint][]) => ({ entries: prizes.map(([status, usdCents], index) => ({ index, status, usdCents }) as Entry) });

describe("prizeSums", () => {
  it("puts each prize where its money is", () => {
    const sums = prizeSums([run(["paid", 5000n], ["held", 3000n], ["pending", 2000n]), run(["claimed", 101n], ["pending", 1n])]);
    expect(sums).toEqual({ paid: 5101n, waiting: 3000n, unpaid: 2001n });
  });

  it("counts a returned prize in none of the three", () => {
    expect(prizeSums([run(["reclaimed", 3000n])])).toEqual({ paid: 0n, waiting: 0n, unpaid: 0n });
  });

  it("is zero without runs", () => {
    expect(prizeSums([])).toEqual({ paid: 0n, waiting: 0n, unpaid: 0n });
  });
});

describe("lockStatus", () => {
  const lock = { state: { kind: "locked" as const }, agreedHex: null, decideBy: 100 };

  it("says what the lock's own state says", () => {
    expect(lockStatus(lock, 50).label).toBe("Waiting for the judges");
    expect(lockStatus(lock, 101).label).toBe("Judging time is over, not paid");
    expect(lockStatus({ ...lock, agreedHex: "ab" }, 101).label).toBe("Judges agreed, not paid yet");
    expect(lockStatus({ ...lock, state: { kind: "paid", runId: 1n } }, 101).label).toBe("Paid");
    expect(lockStatus({ ...lock, state: { kind: "returned" } }, 101).label).toBe("Returned to the sponsor");
  });
});
