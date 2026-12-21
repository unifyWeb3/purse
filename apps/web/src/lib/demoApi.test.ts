import { afterEach, describe, expect, it, vi } from "vitest";
import { createDemoRun, DEMO_BUSY_MESSAGE, DemoApiError, fixDemoAddress } from "./demoApi";

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("demo API client", () => {
  it("shows the busy copy when the global create cap answers 429 demo_busy", async () => {
    stubFetch(429, { error: "demo_busy" });
    const err = await createDemoRun().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DemoApiError);
    expect((err as DemoApiError).message).toBe("The demo is busy — try again in a few minutes, or read the existing receipts");
    expect((err as DemoApiError).message).toBe(DEMO_BUSY_MESSAGE);
    expect((err as DemoApiError).code).toBe("demo_busy");
  });

  it("posts the fix action with run, entry and address, and returns the tx hash", async () => {
    const fetchFn = stubFetch(200, { txHash: "e".repeat(64) });
    const res = await fixDemoAddress(7n, 1, "GABC");
    expect(res).toEqual({ txHash: "e".repeat(64) });
    expect(JSON.parse(String(fetchFn.mock.calls[0][1]?.body))).toEqual({ action: "fix", runId: "7", entryIndex: 1, address: "GABC" });
  });

  it("explains each fix refusal in plain words", async () => {
    stubFetch(409, { error: "entry_not_blocked" });
    await expect(fixDemoAddress(7n, 1, "G")).rejects.toThrow(/isn't blocked/);
    stubFetch(422, { error: "address_not_ready" });
    await expect(fixDemoAddress(7n, 1, "G")).rejects.toThrow(/didn't pass the check/);
    stubFetch(403, { error: "run_over_cap" });
    await expect(fixDemoAddress(7n, 1, "G")).rejects.toThrow(/\$200\.00/);
  });

  it("rejects a fix response without a transaction hash", async () => {
    stubFetch(200, { ok: true });
    await expect(fixDemoAddress(7n, 1, "G")).rejects.toThrow(/no transaction hash/);
  });
});
