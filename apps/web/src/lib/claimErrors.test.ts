import { describe, expect, it } from "vitest";
import { classifyClaimError } from "./claimErrors";

const kind = (e: unknown) => classifyClaimError(e).kind;
const named = (name: string, message = "") => Object.assign(new Error(message), { name });

describe("classifyClaimError", () => {
  it("knows a cancelled passkey step, where nothing can have happened", () => {
    expect(kind(named("NotAllowedError", "The operation either timed out or was not allowed."))).toBe("cancelled");
    expect(kind({ code: 4004, message: "WebAuthn cancelled" })).toBe("cancelled");
  });

  it("knows a browser that can't make passkeys, and doesn't offer to try again", () => {
    expect(classifyClaimError(named("NotSupportedError"))).toMatchObject({ kind: "unsupported", canRetry: false });
  });

  // The claim may have landed. Saying "nothing was spent" here would be a guess.
  it.each([new TypeError("Failed to fetch"), named("SubmissionError", "relayer 502"), new Error("Waited 300 seconds: timeout"), new Error("???")])("never says what happened to the prize when the answer is lost: %s", (e) => {
    const { title, message, canRetry } = classifyClaimError(e);
    expect(title).toBe("Not confirmed");
    expect(message).toMatch(/If it went through, this page will show it/);
    expect(message).not.toMatch(/nothing was/i);
    expect(canRetry).toBe(true);
  });

  it("never repeats raw error text, which can hold transaction details", () => {
    expect(JSON.stringify(classifyClaimError(new Error("HostError: raw internals")))).not.toMatch(/raw internals/);
  });
});
