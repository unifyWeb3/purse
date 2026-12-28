import { describe, expect, it, vi } from "vitest";
import { fundWithTestXlm } from "./friendbot";

const G = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";
const faucet = (known: string[], status = 400) => vi.fn(async (url: string) => (known.some((a) => url.includes(a)) ? new Response('{"detail":"account already funded to starting balance"}', { status }) : new Response("{}"))) as unknown as typeof fetch;

const dropped = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;

describe("test XLM from the faucet", () => {
  it("goes straight to a new account", async () => {
    const pass = vi.fn(async () => true);
    expect(await fundWithTestXlm(G, { fetchImpl: faucet([]), pass })).toBe(true);
    expect(pass).not.toHaveBeenCalled();
  });

  // The faucet turns a known address away, and the button used to call that a success.
  it("reaches an account that already has some by way of a new one", async () => {
    const pass = vi.fn(async (_from: { publicKey(): string }, _to: string) => true);
    expect(await fundWithTestXlm(G, { fetchImpl: faucet([G]), pass })).toBe(true);
    expect(pass.mock.calls[0][1]).toBe(G);
    expect(pass.mock.calls[0][0].publicKey()).not.toBe(G);
  });

  it("is asked for again when a request is dropped", async () => {
    let asked = 0;
    const second = (async () => { if (++asked === 1) throw new TypeError("fetch failed"); return new Response("{}"); }) as typeof fetch;
    expect(await fundWithTestXlm(G, { fetchImpl: second, waitsMs: [1] })).toBe(true);
    expect(asked).toBe(2);
  });

  it("is a failure when the faucet, the network or the last step says no", async () => {
    expect(await fundWithTestXlm(G, { fetchImpl: faucet([G]), pass: async () => false })).toBe(false);
    expect(await fundWithTestXlm(G, { fetchImpl: faucet([G], 500), waitsMs: [1] })).toBe(false);
    expect(await fundWithTestXlm(G, { fetchImpl: dropped, waitsMs: [1] })).toBe(false);
  });
});
