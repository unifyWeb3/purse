import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import type { PayOutcome, Run } from "@purse/client";
import { deployment } from "../src/deployment";
import { buildReplyLink } from "../src/lib/addressReply";
import { claimPubkeyHexForSecret } from "../src/lib/claim";
import type { CheckResult } from "../src/lib/readiness";
import {
  DEMO_CREATE_CAP,
  DEMO_RUN_CAP_USD_CENTS,
  DEMO_RUN_TOTAL_USD_CENTS,
  describeError,
  handleDemo,
  hasDemoFunds,
  inTurn,
  type DemoOps,
} from "./demo";
import { CLAIM_ENTRY_INDEX } from "../src/lib/demoList";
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
    entries: [entry(0, "pending"), entry(1, "pending"), entry(2, "held", "claim", 1)], receipts: [], receipt: null, refusals: [], ...over,
  };
}

function fakeOps(over: Partial<DemoOps> = {}): DemoOps {
  return {
    organizer: ORGANIZER,
    getRun: vi.fn(async () => makeRun()),
    createRun: vi.fn(async () => ({ runId: 9n, txHash: "a".repeat(64) })),
    payRun: vi.fn(async (): Promise<{ outcome: PayOutcome; txHash: string }> => ({ outcome: { status: "refused", refusal: {} as never }, txHash: "b".repeat(64) })),
    reclaim: vi.fn(async () => ({ stroops: 123n, txHash: "c".repeat(64) })),
    setDestination: vi.fn(async () => ({ txHash: "d".repeat(64) })),
    // Blocked: the exchange address / unknown account. Ready: anything else.
    check: vi.fn(async (destination): Promise<CheckResult> =>
      destination.kind === "wallet" && destination.address === deployment.sampleWinners!.walletA
        ? { status: "blocked", code: "exchange_memo", headline: "Blocked", detail: "blocked" }
        : { status: "ready", code: "wallet_exists", headline: "Ready", detail: "ok" },
    ),
    now: () => 1_000,
    canFundRun: vi.fn(async () => true),
    ...over,
  };
}

const allReady = () => ({
  check: vi.fn(async (): Promise<CheckResult> => ({ status: "ready", code: "wallet_exists", headline: "Ready", detail: "ok" })),
});
const freshLimiter = () => createRateLimiter({ limit: 100, windowMs: 60_000 });
const freshCreateLimiter = () => createRateLimiter(DEMO_CREATE_CAP);

describe("/api/demo rate limit", () => {
  it("returns 429 JSON {error:'rate_limited', retryAfterSec} after the per-IP limit", async () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 600_000, now: () => t });
    const ops = fakeOps();
    const call = (ip: string) => handleDemo(post({ action: "create" }, { "x-forwarded-for": ip }), { env: {}, limiter, ops, createLimiter: freshCreateLimiter() });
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
    const deps = { env: {}, limiter, ops: fakeOps(), createLimiter: freshCreateLimiter() };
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
    const deps = { env: {}, limiter: freshLimiter(), ops: fakeOps(), createLimiter: freshCreateLimiter() };
    expect((await handleDemo(post("{"), deps)).status).toBe(400);
    expect((await handleDemo(post({ action: "drain" }), deps)).status).toBe(400);
  });
});

describe("/api/demo create", () => {
  it("creates the 4-entry run and returns a claim link whose key matches the on-chain pubkey", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post({ action: "create" }), { env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() });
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
    expect(params.entries[2].deadline).toBe(1_000 + 90 * 86400);
  });
});

describe("the look at the demo account's balance", () => {
  const holds = (balance: string) => (async () => new Response(JSON.stringify({ balances: [{ asset_type: "native", balance }] }))) as unknown as typeof fetch;

  it("stops the demo only when it read a balance that is too low", async () => {
    expect(await hasDemoFunds(ORGANIZER, holds("2500.0000000"))).toBe(true);
    expect(await hasDemoFunds(ORGANIZER, holds("2499.9999999"))).toBe(false);
  });

  // One dropped request to Horizon used to end the whole demo before it began.
  it("lets the demo start when Horizon drops the connection, fails or answers nonsense", async () => {
    expect(await hasDemoFunds(ORGANIZER, async () => { throw new TypeError("fetch failed"); })).toBe(true);
    expect(await hasDemoFunds(ORGANIZER, async () => new Response("busy", { status: 503 }))).toBe(true);
    expect(await hasDemoFunds(ORGANIZER, async () => new Response("<html>"))).toBe(true);
  });
});

describe("/api/demo pay / reclaim", () => {
  const deps = (ops: DemoOps) => ({ env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() });

  it("pays selected pending entries and reports the on-chain outcome", async () => {
    const ops = fakeOps(allReady());
    const res = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0, 1] }), deps(ops));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ txHash: "b".repeat(64), outcome: "refused" });
    expect(ops.payRun).toHaveBeenCalledWith(5n, [0, 1]);
  });

  it("refuses runs owned by someone else, paid runs, and non-pending entries", async () => {
    const other = fakeOps({ getRun: vi.fn(async () => makeRun({ organizer: Keypair.random().publicKey() })) });
    expect((await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), deps(other))).status).toBe(403);
    // A fully processed run has nothing pending to pay (run.status alone is not the test).
    const paid = fakeOps({ getRun: vi.fn(async () => makeRun({ status: "paid", entries: makeRun().entries.map((e) => ({ ...e, status: "paid" as const })) })) });
    const paidRes = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), deps(paid));
    expect(paidRes.status).toBe(409);
    expect(await paidRes.json()).toEqual({ error: "entry_not_pending" });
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

  it("refuses to pay an entry whose address check is not ready, or could not run", async () => {
    const pay = () => post({ action: "pay", runId: "5", entryIndices: [0] });
    const blocked = fakeOps();
    const res = await handleDemo(pay(), deps(blocked));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "address_not_ready" });
    expect(blocked.payRun).not.toHaveBeenCalled();

    const down = fakeOps({ check: vi.fn(async (): Promise<CheckResult> => ({ status: "error", code: "network", headline: "x", detail: "x" }) as never) });
    expect((await handleDemo(pay(), deps(down))).status).toBe(502);
    expect(down.payRun).not.toHaveBeenCalled();
  });

  it("stops taking new runs when the demo wallet is low", async () => {
    const ops = fakeOps({ canFundRun: vi.fn(async () => false) });
    const res = await handleDemo(post({ action: "create" }), deps(ops));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "demo_low_funds" });
    expect(ops.createRun).not.toHaveBeenCalled();
  });

  it("runs account writes one at a time, and a failed one does not block the next", async () => {
    const log: string[] = [];
    const write = (name: string, fail = false) => () =>
      new Promise<void>((resolve, reject) => {
        log.push(`${name} start`);
        setTimeout(() => { log.push(`${name} end`); if (fail) reject(new Error(name)); else resolve(); }, 5);
      });
    const results = await Promise.allSettled([inTurn(write("a", true)), inTurn(write("b"))]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "fulfilled"]);
    expect(log).toEqual(["a start", "a end", "b start", "b end"]);
  });

  // Run 10 on the earlier contract still has a blocked winner, whom anyone could have replaced and paid.
  it.each([deployment.demoRunId!, 10])("never changes the recorded run %i", async (id) => {
    const ops = fakeOps({ ...allReady(), getRun: vi.fn(async () => makeRun({ id: BigInt(id) })) });
    const runId = String(id);
    for (const body of [{ action: "reclaim", runId, entryIndex: 2 }, { action: "fix", runId, entryIndex: 1, address: Keypair.random().publicKey() }, { action: "pay", runId, entryIndices: [1] }]) {
      const res = await handleDemo(post(body), deps(ops));
      expect(res.status, body.action).toBe(403);
      expect(await res.json()).toEqual({ error: "recorded_run" });
    }
    for (const write of [ops.reclaim, ops.setDestination, ops.payRun]) expect(write).not.toHaveBeenCalled();
  });

  it("redacts secret seeds from the server log line", () => {
    const line = describeError(new Error("bad key S" + "A".repeat(55) + "\n  at x"));
    expect(line).toBe("Error: bad key [redacted] at x");
  });

  it("never leaks upstream error details", async () => {
    const ops = fakeOps({ ...allReady(), payRun: vi.fn(async () => { throw new Error("secret S" + "A".repeat(55)); }) });
    const res = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), deps(ops));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toBe('{"error":"upstream_error"}');
  });
});

describe("/api/demo create caps", () => {
  it("ignores anything in the request body: the run is always the fixed $120.00, 4-entry run", async () => {
    const ops = fakeOps();
    const res = await handleDemo(
      post({ action: "create", entries: [{ label: "x", usdCents: "99999999" }], totalUsdCents: 999999, name: "evil" }),
      { env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() },
    );
    expect(res.status).toBe(200);
    const params = (ops.createRun as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(params.entries).toHaveLength(4);
    expect(params.entries.reduce((a: bigint, e: { usdCents: bigint }) => a + e.usdCents, 0n)).toBe(DEMO_RUN_TOTAL_USD_CENTS);
    expect(DEMO_RUN_TOTAL_USD_CENTS).toBe(12_000n);
    expect(DEMO_RUN_TOTAL_USD_CENTS).toBeLessThanOrEqual(DEMO_RUN_CAP_USD_CENTS);
    expect(params.name).not.toBe("evil");
  });

  it("allows 30 creates per hour per instance across all callers, then answers 429 demo_busy", async () => {
    let t = 0;
    const createLimiter = createRateLimiter({ ...DEMO_CREATE_CAP, now: () => t });
    const limiter = createRateLimiter({ limit: 1000, windowMs: 60_000 });
    const ops = fakeOps(allReady());
    expect(DEMO_CREATE_CAP).toEqual({ limit: 30, windowMs: 3_600_000 });
    // 30 different callers each create once.
    for (let i = 0; i < 30; i++) {
      const res = await handleDemo(post({ action: "create" }, { "x-forwarded-for": `10.0.0.${i}` }), { env: {}, limiter, ops, createLimiter });
      expect(res.status).toBe(200);
    }
    const busy = await handleDemo(post({ action: "create" }, { "x-forwarded-for": "10.9.9.9" }), { env: {}, limiter, ops, createLimiter });
    expect(busy.status).toBe(429);
    expect(await busy.json()).toEqual({ error: "demo_busy" });
    expect(Number(busy.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(ops.createRun).toHaveBeenCalledTimes(30);

    // Other actions are not blocked by the create cap.
    const pay = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), { env: {}, limiter, ops, createLimiter });
    expect(pay.status).toBe(200);

    // The hour rolls over.
    t += 3_600_001;
    expect((await handleDemo(post({ action: "create" }), { env: {}, limiter, ops, createLimiter })).status).toBe(200);
  });

  it("still enforces the per-IP limit before the global cap", async () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const createLimiter = freshCreateLimiter();
    const ops = fakeOps();
    await handleDemo(post({ action: "create" }), { env: {}, limiter, ops, createLimiter });
    const res = await handleDemo(post({ action: "create" }), { env: {}, limiter, ops, createLimiter });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("rate_limited");
  });
});

describe("/api/demo per-run cap and organizer check", () => {
  const deps = (ops: DemoOps) => ({ env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() });
  const calls: Array<[string, Record<string, unknown>]> = [
    ["pay", { runId: "5", entryIndices: [0] }],
    ["fix", { runId: "5", entryIndex: 0, address: deployment.sampleWinners!.walletB }],
    ["reclaim", { runId: "5", entryIndex: 2 }],
  ];

  it.each(calls)("%s refuses a run worth more than $200.00", async (action, rest) => {
    const ops = fakeOps({ getRun: vi.fn(async () => makeRun({ totalUsdCents: DEMO_RUN_CAP_USD_CENTS + 1n })) });
    const res = await handleDemo(post({ action, ...rest }), deps(ops));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "run_over_cap" });
    expect(ops.payRun).not.toHaveBeenCalled();
    expect(ops.setDestination).not.toHaveBeenCalled();
    expect(ops.reclaim).not.toHaveBeenCalled();
  });

  it.each(calls)("%s accepts a run of exactly $200.00 (the cap is inclusive)", async (action, rest) => {
    const ops = fakeOps({ getRun: vi.fn(async () => makeRun({ totalUsdCents: DEMO_RUN_CAP_USD_CENTS })), ...(action === "pay" ? allReady() : {}) });
    expect((await handleDemo(post({ action, ...rest }), deps(ops))).status).toBe(200);
  });

  it.each(calls)("%s refuses a run organized by anyone else", async (action, rest) => {
    const ops = fakeOps({ getRun: vi.fn(async () => makeRun({ organizer: Keypair.random().publicKey() })) });
    const res = await handleDemo(post({ action, ...rest }), deps(ops));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not_demo_run" });
    expect(ops.payRun).not.toHaveBeenCalled();
    expect(ops.setDestination).not.toHaveBeenCalled();
    expect(ops.reclaim).not.toHaveBeenCalled();
  });

  it.each(calls)("%s answers 404 for an unknown run", async (action, rest) => {
    const ops = fakeOps({ getRun: vi.fn(async () => null) });
    expect((await handleDemo(post({ action, ...rest }), deps(ops))).status).toBe(404);
  });
});

describe("/api/demo pay on a part-paid run", () => {
  it("pays entries still pending even though the run already has a payment", async () => {
    const part = makeRun({ status: "paid" });
    part.entries[0] = { ...part.entries[0], status: "paid", stroops: 5n };
    const ops = fakeOps({ getRun: vi.fn(async () => part), ...allReady() });
    const res = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [1] }), { env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() });
    expect(res.status).toBe(200);
    expect(ops.payRun).toHaveBeenCalledWith(5n, [1]);
    // The entry paid in round 1 cannot be paid again.
    const again = await handleDemo(post({ action: "pay", runId: "5", entryIndices: [0] }), { env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() });
    expect(again.status).toBe(409);
  });
});

describe("/api/demo fix", () => {
  const deps = (ops: DemoOps) => ({ env: {}, limiter: freshLimiter(), ops, createLimiter: freshCreateLimiter() });
  const fixed = deployment.sampleWinners!.walletB;
  // makeRun entry 0 is walletA, which fakeOps' check() reports as blocked.
  const body = (over: Record<string, unknown> = {}) => ({ action: "fix", runId: "5", entryIndex: 0, address: fixed, ...over });

  it("replaces the destination of a blocked pending entry with a wallet address", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post(body()), deps(ops));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ txHash: "d".repeat(64) });
    expect(ops.setDestination).toHaveBeenCalledWith(5n, 0, { kind: "wallet", address: fixed });
  });

  it("accepts a muxed M address and stores its base account and id", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post(body({ address: deployment.sampleWinners!.muxed })), deps(ops));
    expect(res.status).toBe(200);
    expect(ops.setDestination).toHaveBeenCalledWith(5n, 0, { kind: "muxed", address: fixed, id: 1n });
  });

  it("rejects anything that is not a G or M address (no claim links, no garbage)", async () => {
    const ops = fakeOps();
    for (const address of ["not an address", "SAAAA", "C" + "A".repeat(55), "claim", fixed + "x", "G".repeat(500)]) {
      const res = await handleDemo(post(body({ address })), deps(ops));
      expect([400]).toContain(res.status);
    }
    expect(ops.setDestination).not.toHaveBeenCalled();
    expect((await handleDemo(post(body({ address: undefined })), deps(ops))).status).toBe(400);
    expect((await handleDemo(post(body({ address: 5 })), deps(ops))).status).toBe(400);
    expect((await handleDemo(post(body({ entryIndex: -1 })), deps(ops))).status).toBe(400);
    expect((await handleDemo(post(body({ entryIndex: "0" })), deps(ops))).status).toBe(400);
    expect((await handleDemo(post(body({ runId: "x" })), deps(ops))).status).toBe(400);
    const bad = await handleDemo(post(body({ address: "not an address" })), deps(ops));
    expect(await bad.json()).toEqual({ error: "bad_address" });
  });

  it("only fixes entries that are still pending", async () => {
    const run = makeRun({ status: "paid" });
    run.entries[0] = { ...run.entries[0], status: "paid", stroops: 5n };
    const ops = fakeOps({ getRun: vi.fn(async () => run) });
    const res = await handleDemo(post(body()), deps(ops));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "entry_not_pending" });
    expect((await handleDemo(post(body({ entryIndex: 99 })), deps(ops))).status).toBe(409);
    expect(ops.setDestination).not.toHaveBeenCalled();
  });

  it("refuses to redirect a winner whose address is not blocked", async () => {
    const ops = fakeOps();
    const res = await handleDemo(post(body({ entryIndex: 1 })), deps({ ...ops, check: vi.fn(async (): Promise<CheckResult> => ({ status: "ready", code: "wallet_exists", headline: "Ready", detail: "ok" })) }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "entry_not_blocked" });
    expect(ops.setDestination).not.toHaveBeenCalled();
  });

  it("gives a claim prize an address only when the winner signed it", async () => {
    const secret = Keypair.random().secret();
    const run = makeRun();
    run.entries[1] = { ...run.entries[1], destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) }, deadline: 9_999 };
    const proofFor = (address: string, key: string, entry = 1) => buildReplyLink(5n, entry, address, key).split(".").pop();
    const ask = async (over: object) => {
      const ops = fakeOps({ getRun: vi.fn(async () => run) });
      const res = await handleDemo(post(body({ entryIndex: 1, ...over })), deps(ops));
      return { status: res.status, body: await res.json(), changed: vi.mocked(ops.setDestination).mock.calls.length };
    };
    expect(await ask({ proof: proofFor(fixed, secret) })).toMatchObject({ status: 200, changed: 1 });
    // Without a signature, with someone else's, for another address or another prize: nothing changes.
    expect(await ask({})).toMatchObject({ status: 409, body: { error: "entry_not_blocked" }, changed: 0 });
    for (const proof of [proofFor(fixed, Keypair.random().secret()), proofFor(Keypair.random().publicKey(), secret), proofFor(fixed, secret, 0), "00", 5]) {
      expect(await ask({ proof })).toMatchObject({ status: 403, body: { error: "reply_not_valid" }, changed: 0 });
    }
  });

  it("does not submit when the replacement address fails the readiness check", async () => {
    const check = vi.fn(async (destination: { kind: string; address?: string }): Promise<CheckResult> =>
      destination.address === fixed
        ? { status: "blocked", code: "account_not_found", headline: "Blocked", detail: "no account" }
        : { status: "blocked", code: "exchange_memo", headline: "Blocked", detail: "blocked" },
    );
    const ops = fakeOps({ check: check as unknown as DemoOps["check"] });
    const res = await handleDemo(post(body()), deps(ops));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "address_not_ready" });
    expect(ops.setDestination).not.toHaveBeenCalled();
  });

  it("answers upstream_error (and submits nothing) when the account service is down", async () => {
    const down = vi.fn(async (): Promise<CheckResult> => ({ status: "error", code: "network", headline: "x", detail: "y" }));
    const ops = fakeOps({ check: down });
    const res = await handleDemo(post(body()), deps(ops));
    expect(res.status).toBe(502);
    expect(ops.setDestination).not.toHaveBeenCalled();
  });

  it("counts against the per-IP rate limit like every other action", async () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const ops = fakeOps();
    const d = { env: {}, limiter, ops, createLimiter: freshCreateLimiter() };
    expect((await handleDemo(post(body()), d)).status).toBe(200);
    const res = await handleDemo(post(body()), d);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("rate_limited");
  });
});
