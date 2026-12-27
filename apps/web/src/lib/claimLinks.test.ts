import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import type { Entry } from "@purse/client";
import { claimPubkeyHexForSecret } from "./claim";
import { buildClaimLink, canFundClaims, claimLinkFor, rememberClaimLink, restoreClaimLink } from "./claimLinks";

const entry = (secret: string) => ({ index: 1, destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) } }) as Pick<Entry, "index" | "destination">;

describe("claimLinkFor", () => {
  const [first, second] = [Keypair.random().secret(), Keypair.random().secret()];

  it("offers a link while the contract accepts its key", () => {
    rememberClaimLink(7n, 1, buildClaimLink(7n, 1, first));
    expect(claimLinkFor(7n, entry(first))).toContain(`/c/7/1#${first}`);
  });

  it("stops offering it once the contract holds another key", () => {
    expect(claimLinkFor(7n, entry(second))).toBeNull();
    expect(claimLinkFor(8n, entry(first))).toBeNull();
  });
});

// Regression: replace a link in tab 2, reload tab 1, tick "I've saved it" while holding only
// the old link. Tab 1 used to pay, which locked the prize behind a link nobody had kept.
describe("paying a claim prize after a reload", () => {
  const [old, current] = [Keypair.random().secret(), Keypair.random().secret()];
  const prize = entry(current); // what the reloaded page reads from the contract
  const oldLink = buildClaimLink(9n, 1, old);

  it("does not take the organizer's word for it", () => {
    expect(canFundClaims(9n, [prize], true)).toBe(false);
  });

  it("refuses the replaced link", () => {
    expect(restoreClaimLink(9n, prize, oldLink)).toBe(false);
    expect(canFundClaims(9n, [prize], true)).toBe(false);
  });

  it("allows it once the current link is pasted and marked as saved", () => {
    expect(restoreClaimLink(9n, prize, ` ${buildClaimLink(9n, 1, current)} `)).toBe(true);
    expect(canFundClaims(9n, [prize], false)).toBe(false);
    expect(canFundClaims(9n, [prize], true)).toBe(true);
  });

  it("needs every link in the round, and none for a round without claims", () => {
    expect(canFundClaims(9n, [prize, { ...prize, index: 2 }], true)).toBe(false);
    expect(canFundClaims(9n, [], false)).toBe(true);
  });
});
