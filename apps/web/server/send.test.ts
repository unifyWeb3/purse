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

  it("503 without a key, 405 for other methods, 400 for bad bodies, 502 when upstream is down", async () => {
    expect((await handleSend(post(valid), {}, deps())).status).toBe(503);
    expect((await handleSend(new Request("http://x/api/send", { method: "PUT" }), { CHANNELS_API_KEY: "k" })).status).toBe(405);
    expect((await handleSend(post("{"), { CHANNELS_API_KEY: "k" }, deps())).status).toBe(400);
    expect((await handleSend(post({ nope: 1 }), { CHANNELS_API_KEY: "k" }, deps())).status).toBe(400);
    const down = vi.fn(async () => { throw new Error("boom k"); });
    const res = await handleSend(post(valid), { CHANNELS_API_KEY: "k" }, deps(down));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("k\"");
  });

  it("GET health never reveals the key", async () => {
    const res = await handleSend(new Request("http://x/api/send"), { CHANNELS_API_KEY: "super-secret" });
    expect(await res.text()).not.toContain("super-secret");
  });
});
