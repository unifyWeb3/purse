import { describe, expect, it, vi } from "vitest";
import { nativeToScVal, Address, xdr } from "@stellar/stellar-sdk";
import { CLAIM_ACCOUNT_WASM_HASH } from "../src/constants";
import { deployment } from "../src/deployment";
import { createRateLimiter } from "./rateLimit";
import { buildRelayerParams, handleSend, DEFAULT_CHANNELS_URL, MAX_SEND_BODY_BYTES } from "./send";

const claimCall = xdr.HostFunction.hostFunctionTypeInvokeContract(
  new xdr.InvokeContractArgs({
    contractAddress: new Address(deployment.contractId!).toScAddress(),
    functionName: "execute",
    args: [new Address(deployment.contractId!).toScVal(), nativeToScVal("claim", { type: "symbol" }), xdr.ScVal.scvVec([])],
  }),
).toXdr("base64");
const codeHashOf = async () => CLAIM_ACCOUNT_WASM_HASH;
const valid = { func: claimCall, auth: ["B"] };
const deps = (fetchImpl?: unknown) => ({ limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }), fetchImpl: fetchImpl as typeof fetch, codeHashOf });

const post = (body: unknown) => new Request("http://localhost/api/send", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

describe("/api/send relayer proxy", () => {
  it("accepts {func, auth[]} and nothing else", () => {
    expect(buildRelayerParams({ func: "AAA", auth: ["B"] })).toEqual({ params: { func: "AAA", auth: ["B"] } });
    for (const bad of [{}, { func: "A" }, { func: "A", auth: [1] }, { xdr: "AAA" }, null, [], "x"]) {
      expect("error" in buildRelayerParams(bad)).toBe(true);
    }
  });

  it("refuses calls it does not sponsor, oversized bodies and floods, without calling the relayer", async () => {
    const upstream = vi.fn(async () => new Response("{}"));
    const env = { CHANNELS_API_KEY: "k" };
    expect((await handleSend(post({ func: "AAAA", auth: [] }), env, deps(upstream))).status).toBe(403);
    expect((await handleSend(post("x".repeat(MAX_SEND_BODY_BYTES + 1)), env, deps(upstream))).status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
    const limited = { limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }), fetchImpl: upstream as unknown as typeof fetch, codeHashOf };
    expect((await handleSend(post(valid), env, limited)).status).toBe(200);
    expect((await handleSend(post(valid), env, limited)).status).toBe(429);
  });

  it("wraps the body as {params}, adds the Bearer key server-side and relays status + body", async () => {
    const upstream = vi.fn(async () => new Response('{"success":true,"data":{"hash":"h"}}', { status: 201, headers: { "content-type": "application/json" } }));
    const res = await handleSend(post(valid), { CHANNELS_API_KEY: "test-key-value" }, deps(upstream));
    expect(res.status).toBe(201);
    expect(await res.text()).toBe('{"success":true,"data":{"hash":"h"}}');
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DEFAULT_CHANNELS_URL);
    expect(JSON.parse(init.body as string)).toEqual({ params: valid });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key-value");
  });

  it("honours CHANNELS_BASE_URL", async () => {
    const upstream = vi.fn(async () => new Response("{}"));
    await handleSend(post(valid), { CHANNELS_API_KEY: "k", CHANNELS_BASE_URL: "https://example.test/relay/" }, deps(upstream));
    expect((upstream.mock.calls[0] as unknown as [string])[0]).toBe("https://example.test/relay/");
  });

  it("405 for other methods, 400 for bad bodies, 502 when nothing gets through", async () => {
    expect((await handleSend(new Request("http://x/api/send", { method: "PUT" }), { CHANNELS_API_KEY: "k" })).status).toBe(405);
    expect((await handleSend(post("{"), { CHANNELS_API_KEY: "k" }, deps())).status).toBe(400);
    expect((await handleSend(post({ nope: 1 }), { CHANNELS_API_KEY: "k" }, deps())).status).toBe(400);
    const down = vi.fn(async () => { throw new Error("boom k"); });
    const res = await handleSend(post(valid), { CHANNELS_API_KEY: "k" }, { ...deps(down), submit: down });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("boom");
  });

  // On 28 December the relayer answered 504 twice in a row, and a winner without a wallet couldn't claim.
  describe("when the relayer isn't enough", () => {
    const env = { CHANNELS_API_KEY: "k" };
    const sent = () => vi.fn(async () => "our-hash");
    const ours = { success: true, data: { hash: "our-hash", status: "confirmed" } };

    it("sends the call itself after a 5xx, 429 or 408, a dropped connection, or without a key", async () => {
      const failures = [async () => new Response("", { status: 504 }), async () => new Response("", { status: 429 }), async () => new Response("", { status: 408 }), async () => { throw new TypeError("fetch failed"); }];
      for (const upstream of failures) {
        const submit = sent();
        const res = await handleSend(post(valid), env, { ...deps(upstream), submit });
        expect(await res.json()).toEqual(ours);
        expect(submit).toHaveBeenCalledWith(valid);
      }
      expect(await (await handleSend(post(valid), {}, { ...deps(), submit: sent() })).json()).toEqual(ours);
    });

    it("starts on its own when the relayer is slow, and takes whichever lands", async () => {
      const never = () => new Promise<Response>(() => undefined);
      expect(await (await handleSend(post(valid), env, { ...deps(never), submit: sent(), patienceMs: 5 })).json()).toEqual(ours);
      const late = () => new Promise<Response>((r) => setTimeout(() => r(new Response('{"success":true,"data":{"hash":"relayed"}}')), 30));
      const broken = async () => { throw new Error("already claimed"); };
      expect(await (await handleSend(post(valid), env, { ...deps(late), submit: broken, patienceMs: 5 })).json()).toEqual({ success: true, data: { hash: "relayed" } });
    });

    it("leaves a refusal by the relayer as it is, and never sends what the policy doesn't allow", async () => {
      const submit = sent();
      expect((await handleSend(post(valid), env, { ...deps(async () => new Response("{}", { status: 400 })), submit })).status).toBe(400);
      expect((await handleSend(post({ func: "AAAA", auth: [] }), {}, { ...deps(), submit })).status).toBe(403);
      expect(submit).not.toHaveBeenCalled();
    });
  });

  it("GET health never reveals the key", async () => {
    const res = await handleSend(new Request("http://x/api/send"), { CHANNELS_API_KEY: "super-secret" });
    expect(await res.text()).not.toContain("super-secret");
  });
});
