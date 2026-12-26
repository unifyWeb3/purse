import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import type { Entry } from "@purse/client";
import { claimPubkeyHexForSecret } from "./claim";
import { buildClaimLink, claimLinkFor, rememberClaimLink } from "./claimLinks";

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
