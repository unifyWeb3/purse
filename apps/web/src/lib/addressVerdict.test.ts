import { describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { encodeMuxedAddress } from "@purse/client/encoding";
import { deployment } from "../deployment";
import { accountVerdict, cleanAddress, isCompleteAddress, looksLikeSecret, problemVerdict, readAddressInput } from "./addressVerdict";
import { checkDestination } from "./readiness";

const w = deployment.sampleWinners!;
const G = Keypair.random().publicKey();
const horizon = (status: number | "throw") => ({
  read: async () => {
    if (status === 404) return null;
    if (status !== 200) throw new Error("no answer");
    return { spendable: 1n, memoRequired: false };
  },
});

async function answer(address: string, status: number | "throw") {
  const input = readAddressInput(address);
  if (input.kind !== "account") throw new Error("not an account");
  const result = await checkDestination({ destination: input.destination, label: "", deadline: 0 }, horizon(status));
  return accountVerdict(input, result);
}

describe("what was pasted", () => {
  it("reads a G address, with stray spaces and quotes", () => {
    expect(readAddressInput(`  "${G}"\n`)).toMatchObject({ kind: "account", address: G });
    expect(cleanAddress(` ${G.slice(0, 10)} ${G.slice(10)} `)).toBe(G);
  });
  it("reads an M address as the account and ID it pays", () => {
    const m = encodeMuxedAddress(G, 42n);
    const input = readAddressInput(m);
    expect(input).toMatchObject({ kind: "account", destination: { kind: "muxed", address: G, id: 42n } });
  });
  it("knows a secret key, even one letter off, and never calls it an address", () => {
    const secret = Keypair.random().secret();
    expect(looksLikeSecret(secret)).toBe(true);
    expect(looksLikeSecret(`${secret.slice(0, 55)}${secret[55] === "A" ? "B" : "A"}`)).toBe(true);
    expect(readAddressInput(secret).kind).toBe("secret");
    expect(looksLikeSecret(G)).toBe(false);
  });
  it("knows a contract address", () => {
    expect(readAddressInput(StrKey.encodeContract(Buffer.alloc(32, 7))).kind).toBe("contract");
  });
  // Protocol 30, November 2026: a contract address with an ID. It was called "not a Stellar address".
  it("knows a contract address with an ID, which starts with W", () => {
    const w = StrKey.encodeMuxedContract(Buffer.alloc(40, 7));
    expect(w[0]).toBe("W");
    expect(readAddressInput(w).kind).toBe("contract");
    expect(readAddressInput(`${w.slice(0, -1)}${w.endsWith("A") ? "B" : "A"}`).kind).toBe("invalid");
  });
  it("calls anything else not an address, with its length", () => {
    expect(readAddressInput("GABC")).toEqual({ kind: "invalid", length: 4 });
    expect(readAddressInput("").kind).toBe("empty");
    expect(readAddressInput("   ").kind).toBe("empty");
  });
  it("a whole address starts the check at once, a part of one doesn't", () => {
    expect(isCompleteAddress(G)).toBe(true);
    expect(isCompleteAddress(G.slice(0, 30))).toBe(false);
    expect(isCompleteAddress(Keypair.random().secret())).toBe(true);
  });
});

describe("what the page says", () => {
  it("never repeats a secret key", () => {
    const said = problemVerdict({ kind: "secret" });
    expect(said.answer).toMatch(/cleared/);
    expect(JSON.stringify(said)).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
  it("says a contract address can't be paid", () => {
    expect(problemVerdict({ kind: "contract" }).answer).toMatch(/contract address/);
  });
  it("says ready for an account that exists", async () => {
    const v = await answer(G, 200);
    expect(v.tone).toBe("ok");
    expect(v.answer).toMatch(/^Yes\./);
  });
  it("says which account and ID an M address pays", async () => {
    const v = await answer(encodeMuxedAddress(G, 42n), 200);
    expect(v.tone).toBe("ok");
    expect(v.answer).toMatch(/pays account G.* with ID 42/);
  });
  it("refuses a listed exchange address and says what to ask for instead", async () => {
    const v = await answer(w.exchangeBlocked, 200);
    expect(v.tone).toBe("bad");
    expect(v.answer).toMatch(/exchange deposit address/);
    expect(v.next).toMatch(/personal wallet address/);
  });
  it("says an account that doesn't exist yet is not ready, not wrong", async () => {
    const v = await answer(G, 404);
    expect(v.tone).toBe("warn");
    expect(v.answer).toMatch(/doesn't exist on testnet/);
  });
  it("says a silent network is not a verdict on the address", async () => {
    const v = await answer(G, "throw");
    expect(v.answer).toMatch(/not checked/);
    expect(v.next).toMatch(/Try again/);
  });
  it("uses no em dash", async () => {
    const all = [problemVerdict({ kind: "empty" }), problemVerdict({ kind: "secret" }), problemVerdict({ kind: "contract" }), problemVerdict({ kind: "invalid", length: 3 }), await answer(G, 200), await answer(G, 404), await answer(w.exchangeBlocked, 200)];
    expect(JSON.stringify(all)).not.toContain("\u2014");
  });
});
