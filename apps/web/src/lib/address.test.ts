import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { encodeMuxedAddress } from "@purse/client/encoding";
import { deployment } from "../deployment";
import { muxedString, parseAddressInput, ADDRESS_INPUT_ERROR } from "./address";
import { isMemoRequiredAddress } from "./blocklist";

describe("M-address decode", () => {
  const sample = deployment.sampleWinners!;

  it("decodes the seeded muxed sample into walletB + id 1", () => {
    const parsed = parseAddressInput(sample.muxed);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.destination.kind === "muxed") {
      expect(parsed.destination.address).toBe(sample.walletB);
      expect(parsed.destination.id).toBe(1n);
    } else {
      throw new Error("expected muxed destination");
    }
  });

  it("round-trips arbitrary 64-bit ids", () => {
    const base = Keypair.random().publicKey();
    for (const id of [0n, 1n, 0xffff_ffff_ffff_ffffn, 9_007_199_254_740_993n]) {
      const m = encodeMuxedAddress(base, id);
      const parsed = parseAddressInput(m);
      expect(parsed.ok && parsed.destination.kind === "muxed" && parsed.destination.address === base && parsed.destination.id === id).toBe(true);
      if (parsed.ok && parsed.destination.kind === "muxed") expect(muxedString(parsed.destination)).toBe(m);
    }
  });

  it("accepts G and rejects junk with the product error text", () => {
    expect(parseAddressInput(sample.walletA)).toEqual({ ok: true, destination: { kind: "wallet", address: sample.walletA } });
    for (const bad of ["", "   ", "GABC", "hello", sample.walletA.slice(0, -1) + "A", "C" + sample.walletA.slice(1)]) {
      const r = parseAddressInput(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe(ADDRESS_INPUT_ERROR);
    }
  });

  it("the seeded exchange sample is on the bundled memo-required list", () => {
    expect(isMemoRequiredAddress(sample.exchangeBlocked)).toBe(true);
    expect(isMemoRequiredAddress(sample.walletA)).toBe(false);
  });
});
