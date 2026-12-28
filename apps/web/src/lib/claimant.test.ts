import { describe, expect, it } from "vitest";
import { claimant } from "./claimant";

describe("who claimed a prize", () => {
  it("is you when the account that has it is the one you just used", () => {
    expect(claimant("CA", "CA")).toBe("you");
    // Claimed a moment ago, and the run hasn't been read again yet.
    expect(claimant("CA", null)).toBe("you");
  });

  // Two browsers claimed with one link at once. Both used to say "your prize".
  it("is someone else when your claim lost the race", () => {
    expect(claimant("CA", "CB")).toBe("someone else");
  });

  it("isn't known when the link is opened later", () => {
    expect(claimant(null, "CB")).toBe("unknown");
  });
});
