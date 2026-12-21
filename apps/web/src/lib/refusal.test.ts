import { describe, expect, it } from "vitest";
import type { Refusal, RefusalReason } from "@purse/client";
import { describeRefusal, refusalLimitsText, refusalPriceText, refusalTimeText } from "./refusal";

function refusal(reason: RefusalReason, over: Partial<Refusal> = {}): Refusal {
  return {
    reason,
    reflectorPrice: 9_381_200_000_000n,
    redstonePrice: 9_378_000_000_000n,
    reflectorTs: 1_000_000 - 120,
    redstoneTs: 1_000_000 - 108_000,
    reflectorMaxAge: 900,
    redstoneMaxAge: 21_600,
    maxDivergenceBps: 200,
    divergenceBps: 0,
    observedAt: 1_000_000,
    ...over,
  };
}

describe("refusal copy", () => {
  it("explains the 30-hour-old RedStone price with age and limit", () => {
    const c = describeRefusal(refusal("redstone_stale"));
    expect(c.title).toBe("RedStone price is stale");
    expect(c.summary).toBe("RedStone price is stale (1d 6h old, limit 6h).");
  });

  it("explains reflector staleness and divergence in plain words", () => {
    expect(describeRefusal(refusal("reflector_stale", { reflectorTs: 1_000_000 - 901 })).summary).toBe("Reflector price is stale (15m old, limit 15m).");
    expect(describeRefusal(refusal("divergent", { divergenceBps: 450 })).summary).toBe("The two price sources differ by 4.50%, over the 2.00% limit.");
  });

  it("covers unavailable and future readings", () => {
    expect(describeRefusal(refusal("reflector_unavailable", { reflectorPrice: 0n, reflectorTs: 0 })).title).toBe("Reflector price unavailable");
    expect(describeRefusal(refusal("redstone_unavailable")).title).toBe("RedStone price unavailable");
    expect(describeRefusal(refusal("reflector_future")).title).toBe("Reflector timestamp is in the future");
    expect(describeRefusal(refusal("redstone_future")).title).toBe("RedStone timestamp is in the future");
  });

  it("never shows internal names or units", () => {
    const reasons: RefusalReason[] = ["reflector_unavailable", "redstone_unavailable", "reflector_future", "redstone_future", "reflector_stale", "redstone_stale", "divergent"];
    for (const r of reasons) {
      const c = describeRefusal(refusal(r));
      const text = `${c.title} ${c.summary} ${c.rule}`;
      expect(text).not.toMatch(/stroop|i128|u64|pay_run|bps|_/i);
    }
  });

  it("missing readings read unavailable, never a number", () => {
    expect(refusalPriceText(0n)).toBe("unavailable");
    expect(refusalTimeText(0)).toBe("unavailable");
    expect(refusalLimitsText(refusal("divergent"))).toBe("15m / 6h / 2.00%");
  });
});
