import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import type { PayOutcome, Run } from "@purse/client";
import { deployment } from "../src/deployment";
import { claimPubkeyHexForSecret } from "../src/lib/claim";
import { CLAIM_ENTRY_INDEX, handleDemo, type DemoOps } from "./demo";
import { createRateLimiter } from "./rateLimit";

const ORGANIZER = deployment.demoOrganizer!;

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/demo", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function makeRun(over: Partial<Run> = {}): Run {
  const entry = (index: number, status: "pending" | "paid" | "held", kind: "wallet" | "claim" = "wallet", deadline = 0) => ({
    index, label: `w${index}`, usdCents: 1000n, status, stroops: 0n, claimedAt: 0, claimTo: null, deadline,
    destination: kind === "wallet" ? { kind: "wallet" as const, address: deployment.sampleWinners!.walletA } : { kind: "claim" as const, pubkeyHex: "00".repeat(32) },
  });
  return {
    id: 5n, organizer: ORGANIZER, name: "demo", createdAt: 1, totalUsdCents: 3000n, status: "created",
    entries: [entry(0, "pending"), entry(1, "pending"), entry(2, "held", "claim", 1)], receipt: null, refusals: [], ...over,
  };
}

function fakeOps(over: Partial<DemoOps> = {}): DemoOps {
  return {
    organizer: ORGANIZER,
    getRun: vi.fn(async () => makeRun()),
    createRun: vi.fn(async () => ({ runId: 9n, txHash: "a".repeat(64) })),
    payRun: vi.fn(async (): Promise<{ outcome: PayOutcome; txHash: string }> => ({ outcome: { status: "refused", refusal: {} as never }, txHash: "b".repeat(64) })),
    reclaim: vi.fn(async () => ({ stroops: 123n, txHash: "c".repeat(64) })),
    now: () => 1_000,
    ...over,
  };
}

const freshLimiter = () => createRateLimiter({ limit: 100, windowMs: 60_000 });

describe("/api/demo rate limit", () => {
  it("returns 429 JSON {error:'rate_limited', retryAfterSec} after the per-IP limit", async () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 600_000, now: () => t });
    const ops = fakeOps();
    const call = (ip: string) => handleDemo(post({ action: "create" }, { "x-forwarded-for": ip }), { env: {}, limiter, ops });
    expect((await call("1.1.1.1")).status).toBe(200);
    expect((await call("1.1.1.1")).status).toBe(200);
    t += 30_000;
    const res = await call("1.1.1.1");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("570");
    expect(await res.json()).toEqual({ error: "rate_limited", retryAfterSec: 570 });
    expect((await call("2.2.2.2")).status).toBe(200); // other IPs unaffected
  });

  it("counts rejected requests too (no free probing of the key)", async () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const deps = { env: {}, limiter, ops: fakeOps() };
    await handleDemo(post("not json"), deps);
    await handleDemo(post({ action: "nope" }), deps);
    expect((await handleDemo(post({ action: "create" }), deps)).status).toBe(429);
  });
});

describe("/api/demo guards", () => {
  it("is POST only", async () => {
    const res = await handleDemo(new Request("http://localhost/api/demo"), { env: {}, limiter: freshLimiter() });
    expect(res.status).toBe(405);
  });

  it("answers 503 demo_unavailable when the server secret is absent", async () => {
    const res = await handleDemo(post({ action: "create" }), { env: {}, limiter: freshLimiter() });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "demo_unavailable" });
  });

  it("rejects bad JSON and unknown actions", async () => {
    const deps = { env: {}, limiter: freshLimiter(), ops: fakeOps() };
    expect((await handleDemo(post("{"), deps)).status).toBe(400);
    expect((await handleDemo(post({ action: "drain" }), deps)).status).toBe(400);
  });
});

describe("/api/demo create", () => {
  it("creates the 4-entry run and returns a claim link whose key matches the on-chain pubkey", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post({ action: "create" }), { env: {}, limiter: freshLimiter(), ops });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { runId: string; claimIndex: number; claimLink: string; createTxHash: string };
    expect(body.runId).toBe("9");
    expect(body.claimIndex).toBe(CLAIM_ENTRY_INDEX);
    const [path, secret] = body.claimLink.split("#");
    expect(path).toBe("/c/9/2");
    expect(Keypair.fromSecret(secret).secret()).toBe(secret);

    const params = (ops.createRun as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(params.entries.map((e: { usdCents: bigint }) => e.usdCents)).toEqual([5000n, 2000n, 3000n, 2000n]);
    expect(params.entries[1].destination).toEqual({ kind: "wallet", address: deployment.sampleWinners!.exchangeBlocked });
    expect(params.entries[3].destination).toMatchObject({ kind: "muxed", address: deployment.sampleWinners!.walletB, id: 1n });
    expect(params.entries[2].destination.pubkeyHex).toBe(claimPubkeyHexForSecret(secret));
    expect(params.entries[2].deadline).toBe(1_000 + 7 * 86400);
  });
});

describe("/api/demo pay / reclaim", () => {
  const deps = (ops: DemoOps) => ({ env: {}, limiter: freshLimiter(), ops });

  it("pays selected pending entries and reports the on-chain outcome", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0, 1] }), deps(ops));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ txHash: "b".repeat(64), outcome: "refused" });
    expect(ops.payRun).toHaveBeenCalledWith(5n, [0, 1]);
  });

  it("refuses runs owned by someone else, paid runs, and non-pending entries", async () => {
    const other = fakeOps({ getRun: vi.fn(async () => makeRun({ organizer: Keypair.random().publicKey() })) });
    expect((await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), deps(other))).status).toBe(403);
    const paid = fakeOps({ getRun: vi.fn(async () => makeRun({ status: "paid" })) });
    expect((await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), deps(paid))).status).toBe(409);
    const ops = fakeOps();
    expect((await handleDemo(post({ action: "pay", runId: "5", entryIndices: [2] }), deps(ops))).status).toBe(409);
    expect((await handleDemo(post({ action: "pay", runId: "5", entryIndices: [9] }), deps(ops))).status).toBe(409);
    expect(ops.payRun).not.toHaveBeenCalled();
  });

  it("validates indices", async () => {
    const ops = fakeOps();
    for (const entryIndices of [[], [0, 0], [-1], ["1"], "0", [1.5]]) {
      expect((await handleDemo(post({ action: "pay", runId: "5", entryIndices }), deps(ops))).status).toBe(400);
    }
    expect((await handleDemo(post({ action: "pay", runId: "x", entryIndices: [0] }), deps(ops))).status).toBe(400);
  });

  it("reclaims only expired held claim entries", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post({ action: "reclaim", runId: "5", entryIndex: 2 }), deps(ops));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ txHash: "c".repeat(64), stroops: "123" });
    const early = fakeOps({ now: () => 0 });
    expect((await handleDemo(post({ action: "reclaim", runId: "5", entryIndex: 2 }), deps(early))).status).toBe(409);
    expect((await handleDemo(post({ action: "reclaim", runId: "5", entryIndex: 0 }), deps(ops))).status).toBe(409);
  });

  it("never leaks upstream error details", async () => {
    const ops = fakeOps({ payRun: vi.fn(async () => { throw new Error("secret S" + "A".repeat(55)); }) });
    const res = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), deps(ops));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toBe('{"error":"upstream_error"}');
  });
});
