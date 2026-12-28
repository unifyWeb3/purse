import { describe, expect, it, vi } from "vitest";
import { fundWithTestXlm } from "./friendbot";

const G = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";
const faucet = (known: string[], status = 400) => vi.fn(async (url: string) => (known.some((a) => url.includes(a)) ? new Response('{"detail":"account already funded to starting balance"}', { status }) : new Response("{}"))) as unknown as typeof fetch;

describe("test XLM from the faucet", () => {
  it("goes straight to a new account", async () => {
    const pass = vi.fn(async () => true);
    expect(await fundWithTestXlm(G, faucet([]), pass)).toBe(true);
    expect(pass).not.toHaveBeenCalled();
  });

  // The faucet turns a known address away, and the button used to call that a success.
  it("reaches an account that already has some by way of a new one", async () => {
    const pass = vi.fn(async (_from: { publicKey(): string }, _to: string) => true);
    expect(await fundWithTestXlm(G, faucet([G]), pass)).toBe(true);
    expect(pass.mock.calls[0][1]).toBe(G);
    expect(pass.mock.calls[0][0].publicKey()).not.toBe(G);
  });

  it("is a failure when the faucet, the network or the last step says no", async () => {
    expect(await fundWithTestXlm(G, faucet([G]), async () => false)).toBe(false);
    expect(await fundWithTestXlm(G, faucet([G], 500))).toBe(false);
    expect(await fundWithTestXlm(G, (async () => { throw new TypeError("fetch failed"); }) as typeof fetch)).toBe(false);
  });
});
