import { Buffer as BrowserBuffer } from "buffer/";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { encodeMuxedAddress, type NewEntry } from "@purse/client";
import { toBase64Url } from "./base64url";
import { listFromText, listInFragment, listToText, listTotal, lockPath } from "./lockList";

afterEach(() => vi.unstubAllGlobals());

const wallet = () => Keypair.random().publicKey();
const entry = (label: string, usdCents: bigint, address = wallet()): NewEntry => ({ label, usdCents, destination: { kind: "wallet", address } });
const muxed = (label: string, usdCents: bigint, id: bigint): NewEntry => ({ label, usdCents, destination: { kind: "muxed", address: wallet(), id } });
/** A link's text made from raw rows, to try what no honest page would write. */
const textOf = (rows: unknown) => toBase64Url(new TextEncoder().encode(JSON.stringify(rows)));

describe("a winner list in a link", () => {
  it("round trips wallets, muxed addresses and names that are not ASCII", () => {
    const winners = [entry("Ada Okafor", 5_000n), muxed("Zainab Kéita", 3_000n, 1n), entry("王芳 🎉", 2_000n), muxed("Tomi", 1n, 18_446_744_073_709_551_615n)];
    expect(listFromText(listToText(winners))).toEqual(winners);
  });

  it("round trips the most the contract takes and refuses one more", () => {
    const winners = Array.from({ length: 20 }, (_, i) => entry(`Winner ${i + 1}`, BigInt(i + 1)));
    expect(listFromText(listToText(winners))).toEqual(winners);
    expect(listFromText(textOf(winners.concat(entry("Winner 21", 1n)).map((w) => [w.label, w.usdCents.toString(), (w.destination as { address: string }).address])))).toBeNull();
  });

  it("works when Buffer is the browser's package", () => {
    vi.stubGlobal("Buffer", BrowserBuffer);
    const winners = [entry("Ada Okafor", 5_000n), muxed("Zainab Kéita", 3_000n, 7n)];
    expect(listFromText(listToText(winners))).toEqual(winners);
  });

  it("will not write a link for a claim destination, which no lock can pay", () => {
    expect(() => listToText([{ label: "Ada", usdCents: 100n, destination: { kind: "claim" } } as NewEntry])).toThrow(/addresses only/);
  });

  it("is the same list in a path and in its fragment", () => {
    const winners = [entry("Ada", 100n)];
    const path = lockPath(5n, winners);
    expect(path.startsWith("/lock/5#w=")).toBe(true);
    expect(listInFragment(path.slice(path.indexOf("#")))).toEqual(winners);
    expect(lockPath("5")).toBe("/lock/5");
    expect(listInFragment("")).toBeNull();
    expect(listInFragment("#x=1")).toBeNull();
  });

  it("adds up the dollars exactly", () => {
    expect(listTotal([])).toBe(0n);
    expect(listTotal([entry("a", 5_000n), entry("b", 3_000n), entry("c", 2_000n)])).toBe(10_000n);
  });
});

describe("a list that cannot be trusted gives null", () => {
  const good = (): [string, string, string] => ["Ada", "100", wallet()];

  it("refuses amounts that are not whole positive cents in text", () => {
    for (const cents of ["0", "-5", "1.5", "01", "1e3", " 5", "", "5000000000000000", 5, null]) {
      expect(listFromText(textOf([[good()[0], cents, good()[2]]]))).toBeNull();
    }
    expect(listFromText(textOf([["Ada", "999999999999999", wallet()]]))).not.toBeNull();
  });

  it("refuses an empty list, a missing or empty label, and rows of the wrong shape", () => {
    for (const rows of [[], {}, "x", [["", "100", wallet()]], [[5, "100", wallet()]], [["Ada", "100", 5]], [null], ["abc"]]) {
      expect(listFromText(textOf(rows))).toBeNull();
    }
  });

  it("refuses an address that is not a wallet or a muxed one, and a claim destination", () => {
    for (const address of ["", "not an address", wallet().slice(0, -1), `${wallet().slice(0, -1)}A`, "claim", "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F"]) {
      expect(listFromText(textOf([["Ada", "100", address]]))).toBeNull();
    }
    expect(listFromText(textOf([["Ada", "100", encodeMuxedAddress(wallet(), 3n)]]))).not.toBeNull();
  });

  it("refuses damaged, empty, missing or too long text without throwing", () => {
    const text = listToText([entry("Ada", 100n)]);
    for (const bad of [null, undefined, "", "!!!", "e30", text.slice(0, 20), `${text}${text}`, "A".repeat(8_001), "%%%"]) {
      expect(listFromText(bad)).toBeNull();
    }
  });

  it("refuses text that decodes but is not JSON", () => {
    expect(listFromText(toBase64Url(new TextEncoder().encode("hello")))).toBeNull();
    expect(listFromText(toBase64Url(Uint8Array.from([0xff, 0xfe, 0xfd])))).toBeNull();
  });
});

// A reviewer on 29 December: a very long or right-to-left label pushes the address out of a judge's sight.
describe("a label that hides what a judge signs", () => {
  const row = (label: string) => toBase64Url(new TextEncoder().encode(JSON.stringify([[label, "100", "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO"]])));
  it.each([["right-to-left", "Ada\u202Eadrian"], ["a line break", "Ada\nBo"], ["an invisible mark", "Ada\u200B"], ["61 letters", "a".repeat(61)], ["only spaces", "   "]])("isn't read: %s", (_name, label) => {
    expect(listFromText(row(label))).toBeNull();
  });
  it("leaves ordinary names alone", () => {
    expect(listFromText(row("Sadé Ọlá, 日本"))).toHaveLength(1);
  });
});
