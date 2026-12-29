import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import type { NewEntry, RateQuote, Run } from "@purse/client";
import { ClaspClient, type Ballot, type Lock } from "@purse/client/clasp";
import recorded from "../src/lib/fixtures/run1001.json";
import { deployment } from "../src/deployment";
import { lockPath } from "../src/lib/lockList";
import type { CheckResult } from "../src/lib/readiness";
import { parsePrefill } from "../src/lib/prefill";
import { parseWinnerList } from "../src/lib/winnerList";
import { answerMcp, handleMcp, TOOLS, type McpWorld } from "./mcp";
import { createRateLimiter } from "./rateLimit";

const run1001 = JSON.parse(JSON.stringify(recorded), (_, v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? BigInt(v) : v)) as Run;
const SITE = "https://purse.example";
const G = deployment.sampleWinners!.walletA;
const ready: CheckResult = { status: "ready", code: "wallet_exists", headline: "Ready", detail: "Account exists on testnet and can receive XLM." };
const W = deployment.sampleWinners!.walletB;
const wallet = (label: string, usdCents: bigint, address: string): NewEntry => ({ label, usdCents, destination: { kind: "wallet", address } });
const winners = [wallet("Ada O.", 7_000n, G), wallet("Bo", 3_000n, W)];
const clasp = new ClaspClient();
const signedList = clasp.listHash(7n, winners);
/** Lock 7: $100.00, two of three judges needed, two have signed `winners`. */
const lock7: Lock = {
  agreedHex: signedList, agreedAt: 1_798_600_100, id: 7n, sponsor: W, name: "Spring prizes", promisedCents: 10_000n, held: 10_000_000_000n, needed: 2, lockedAt: 1_798_500_000, decideBy: 1_799_000_000, state: { kind: "locked" },
  judges: ["Ife", "Bayo", "Ngozi"].map((name, i) => ({ name, keyHex: `04${String(i).repeat(128)}` })),
  votes: [{ judge: 0, listHex: signedList, turn: 1, at: 1_798_600_000 }, { judge: 2, listHex: signedList, turn: 1, at: 1_798_600_100 }],
};
const lockWorld = (lock: Lock = lock7) => ({
  getLock: vi.fn(async (id: bigint) => (id === lock.id ? lock : null)),
  getBallot: vi.fn(async (): Promise<Ballot | null> => null),
  totals: vi.fn(async () => [15, 27, 15]),
  listHash: (id: bigint, w: NewEntry[]) => clasp.listHash(id, w),
  ready: vi.fn(async (id: bigint, w: NewEntry[]) => { const listHex = clasp.listHash(id, w); return { listHex, signed: lock.votes.filter((v) => v.listHex === listHex).length, needed: lock.needed, agreed: lock.agreedHex === listHex, cents: 10_000n, stroops: 9_000_000_000n, held: lock.held, freeAfter: 0 }; }),
  openLock: vi.fn(async (_body: string) => new Response(JSON.stringify({ paid: true, runId: "1709", txHash: "ab".repeat(32) }))),
});
const world = (over: Partial<McpWorld> = {}): McpWorld => ({
  getRun: vi.fn(async (id: bigint) => (id === 1001n ? run1001 : null)),
  getRunBytes: vi.fn(async () => 2_000),
  getRate: vi.fn(async (): Promise<RateQuote> => ({ status: "fresh", proof: run1001.receipts[0].rate })),
  check: vi.fn(async () => ready),
  ...lockWorld(),
  site: SITE,
  ...over,
});

interface Answer { http: number; body: { id: unknown; result?: Record<string, never> & { content: { text: string }[]; isError: boolean; structuredContent: Record<string, never> }; error?: { code: number; message: string; data?: unknown } } }
const ask = async (method: string, params: object = {}, w = world()) => (await answerMcp({ jsonrpc: "2.0", id: 1, method, params }, w)) as Answer;
const call = async (name: string, args: object = {}, w = world()) => (await ask("tools/call", { name, arguments: args }, w)).body.result!;

describe("the tools", () => {
  it("are seven, only pay_lock sends anything, and none takes a key or a claim link", async () => {
    const { tools } = (await ask("tools/list")).body.result as unknown as { tools: { name: string; annotations: object; inputSchema: { properties: object; additionalProperties: boolean } }[] };
    expect(tools.map((t) => t.name)).toEqual(["check_address", "get_live_rate", "get_receipt", "verify_receipt", "prepare_run", "check_lock", "pay_lock"]);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: t.name !== "pay_lock", destructiveHint: false, idempotentHint: true });
      expect(t.inputSchema.additionalProperties).toBe(false);
      expect(Object.keys(t.inputSchema.properties).join()).not.toMatch(/secret|key|sign|claim/i);
    }
  });

  it("check_address says whether an address can receive a prize", async () => {
    expect(await call("check_address", { address: G })).toMatchObject({ isError: false, structuredContent: { address: G, canReceive: true } });
    const blocked = world({ check: async () => ({ status: "blocked", code: "exchange_memo", headline: "", detail: "It needs a memo.", meta: "Listed as Bitstamp." }) });
    expect(await call("check_address", { address: G }, blocked)).toMatchObject({ isError: false, structuredContent: { canReceive: false, reason: "exchange_memo" } });
    expect((await call("check_address", { address: "hello" })).isError).toBe(true);
    expect((await call("check_address", { address: G }, world({ check: async () => ({ status: "error", code: "network", headline: "", detail: "" }) }))).content[0].text).toMatch(/wasn't checked/);
  });

  it("get_live_rate gives both prices and the midpoint, or why nobody would be paid", async () => {
    const fresh = await call("get_live_rate");
    expect(fresh.structuredContent).toMatchObject({ wouldPay: true, midpointUsdPerXlm: "0.11563539", reflector: { usdPerXlm: "0.11570785" }, redstone: { usdPerXlm: "0.11556294" } });
    const refusal = { ...run1001.receipts[0].rate, reason: "redstone_stale" as const };
    const refused = await call("get_live_rate", {}, world({ getRate: async () => ({ status: "refused", refusal }) }));
    expect(refused).toMatchObject({ isError: false, structuredContent: { wouldPay: false, midpointUsdPerXlm: null } });
    expect(refused.content[0].text).toMatch(/would refuse to pay now/);
  });

  it("get_receipt reads a run by its number", async () => {
    const { structuredContent: r } = await call("get_receipt", { run: 1001 });
    expect(r).toMatchObject({ run: "1001", receipt: `${SITE}/r/1001`, payments: [{ usd: "$100.00" }, { usd: "$20.00" }] });
    expect((r as unknown as { winners: object[] }).winners[0]).toMatchObject({ label: "Ada O.", usd: "$50.00", xlm: "432.3935538", status: "Paid", goesTo: G });
    expect((await call("get_receipt", { run: 7 })).content[0].text).toMatch(/There is no run with the number 7/);
    for (const run of ["x", -1, 1.5, null, "1001; DROP"]) expect((await call("get_receipt", { run })).isError, String(run)).toBe(true);
  });

  it("verify_receipt reruns every check, and says which one fails", async () => {
    // As many as the receipt page shows, which also measures the stored run.
    expect((await call("verify_receipt", { run: 1001 })).content[0].text).toMatch(/^All 19 checks pass/);
    expect((await call("verify_receipt", { run: 1001 }, world({ getRunBytes: async () => 70_000 }))).structuredContent).toMatchObject({ passed: false });
    const edited = structuredClone(run1001);
    edited.receipts[0].payouts[0].stroops += 1n;
    const bad = await call("verify_receipt", { run: 1001 }, world({ getRun: async () => edited }));
    expect(bad.structuredContent).toMatchObject({ passed: false });
    expect(bad.content[0].text).toMatch(/^3 of \d+ checks fail/);
    expect((await call("verify_receipt", { run: 1001 }, world({ getRun: async () => ({ ...run1001, receipts: [] }) }))).content[0].text).toMatch(/no payment to check/);
  });

  it("prepare_run gives a link that opens exactly this list, and saves nothing", async () => {
    const winners = [{ label: 'Team "Baobab", Lagos', usd: "1,250.00", address: G }, { label: "No wallet", usd: "50" }];
    const { structuredContent: r, isError } = await call("prepare_run", { name: "Spring & Summer", winners });
    expect(isError).toBe(false);
    expect(r).toMatchObject({ winners: 2, claimLinks: 1, totalUsd: "$1,300.00", saved: false, paid: false });
    const link = (r as unknown as { link: string }).link;
    expect(link.startsWith(`${SITE}/new#`)).toBe(true);
    const opened = parsePrefill(link.slice(link.indexOf("#")))!;
    expect(opened.name).toBe("Spring & Summer");
    expect(parseWinnerList(opened.list)).toMatchObject({ ok: true, claims: 1, winners: [{ label: 'Team "Baobab", Lagos', usd: "1,250.00", address: G }, { label: "No wallet", usd: "50", mode: "claim" }] });
  });

  it("prepare_run names every mistake instead of preparing half a list", async () => {
    const bad = await call("prepare_run", { name: "x", winners: [{ label: "A", usd: "12,50", address: G }, { label: "", usd: "5" }, { label: "C", usd: "5", address: "GABC" }] });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toMatch(/Nothing was prepared.*Winner 1.*Winner 2.*Winner 3/);
    expect((await call("prepare_run", { name: "x", winners: [] })).isError).toBe(true);
    expect((await call("prepare_run", { name: "x", winners: Array(51).fill({ label: "A", usd: "1" }) })).content[0].text).toMatch(/at most 50/);
    expect((await call("prepare_run", { name: "x", winners: [null, 5] })).isError).toBe(true);
  });

  it("refuse anything with a secret key in it, use nothing of it and don't repeat it", async () => {
    const secret = Keypair.random().secret();
    for (const [name, args] of [["check_address", { address: secret }], ["get_receipt", { run: `https://purse.example/c/1001/2#${secret}` }], ["prepare_run", { name: "x", winners: [{ label: secret, usd: "5" }] }]] as const) {
      const w = world();
      const said = await call(name, args, w);
      expect(said.isError).toBe(true);
      expect(JSON.stringify(said)).not.toContain(secret);
      expect(w.getRun).not.toHaveBeenCalled();
      expect(w.check).not.toHaveBeenCalled();
    }
    // An address isn't a secret, even when its letters could be read as one.
    expect((await call("check_address", { address: G })).isError).toBe(false);
  });

  it("answer a dead network and unknown input in words", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const down = await call("get_receipt", { run: 1001 }, world({ getRun: async () => { throw new TypeError("fetch failed: secret internals"); } }));
    expect(down).toMatchObject({ isError: true });
    expect(down.content[0].text).toBe("Stellar testnet didn't answer. Nothing was changed. Try again.");
    expect((await call("get_receipt", { run: 1001, verbose: true })).content[0].text).toMatch(/Unknown input: verbose/);
    log.mockRestore();
  });
});

describe("the protocol", () => {
  const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
  const limiter = () => createRateLimiter({ limit: 100, windowMs: 60_000 });
  const post = async (body: unknown, headers: Record<string, string> = {}, l = limiter(), method = "POST") => {
    const res = await handleMcp(new Request(`${SITE}/api/mcp`, { method, headers: { "content-type": "application/json", ...headers }, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) }), { limiter: l, world: world() });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  };
  const modern = (method: string, params: object = {}, headers: Record<string, string> = {}) =>
    post({ jsonrpc: "2.0", id: 9, method, params: { ...params, _meta: meta } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...("name" in params ? { "mcp-name": String(params.name) } : {}), ...headers });

  it("serves the current revision without a handshake", async () => {
    expect((await modern("server/discover")).body.result).toMatchObject({ resultType: "complete", supportedVersions: expect.arrayContaining(["2026-07-28"]), capabilities: { tools: {} }, cacheScope: "public" });
    expect((await modern("tools/list")).body.result.tools).toHaveLength(TOOLS.length);
    expect((await modern("tools/call", { name: "verify_receipt", arguments: { run: 1001 } })).body).toMatchObject({ id: 9, result: { resultType: "complete", isError: false } });
  });

  it("refuses headers that don't match the body, and versions it doesn't know", async () => {
    expect(await modern("tools/list", {}, { "mcp-method": "tools/call" })).toMatchObject({ status: 400, body: { error: { code: -32020 } } });
    expect(await modern("tools/call", { name: "get_receipt", arguments: { run: 1001 } }, { "mcp-name": "prepare_run" })).toMatchObject({ status: 400, body: { error: { code: -32020 } } });
    expect(await modern("tools/call", { name: "get_live_rate" }, { "mcp-name": "=?base64?Z2V0X2xpdmVfcmF0ZQ==?=" })).toMatchObject({ status: 200 });
    expect(await post({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } } }, { "mcp-protocol-version": "1900-01-01" })).toMatchObject({ status: 400, body: { error: { code: -32022, data: { requested: "1900-01-01" } } } });
    expect(await modern("nothing/here")).toMatchObject({ status: 404, body: { error: { code: -32601 } } });
  });

  it("still serves clients that begin with initialize", async () => {
    const hello = (protocolVersion: string) => post({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion, capabilities: {} } });
    expect((await hello("2025-06-18")).body.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "purse" } });
    expect((await hello("2024-01-01")).body.result.protocolVersion).toBe("2025-11-25");
    expect(await post({ jsonrpc: "2.0", method: "notifications/initialized" })).toMatchObject({ status: 202, body: null });
    expect((await post({ jsonrpc: "2.0", id: 1, method: "ping" })).body.result).toEqual({});
    expect((await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "2025-06-18" })).body.result.tools).toHaveLength(7);
  });

  it("turns down what isn't one request", async () => {
    expect(await post("{")).toMatchObject({ status: 400, body: { error: { code: -32700 } } });
    expect(await post([{ jsonrpc: "2.0", id: 1, method: "ping" }])).toMatchObject({ status: 400, body: { error: { code: -32600 } } });
    expect((await post(null, {}, limiter(), "GET")).status).toBe(405);
    expect((await post(`"${"x".repeat(70_000)}"`)).status).toBe(413);
  });

  it("is closed to other sites' pages and to a caller in a hurry", async () => {
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    expect((await post(ping, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(ping, { origin: SITE })).status).toBe(200);
    expect((await post(ping, { origin: "http://localhost:6274" })).status).toBe(200);
    const two = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const from = { "x-forwarded-for": "9.9.9.9" };
    expect([(await post(ping, from, two)).status, (await post(ping, from, two)).status, (await post(ping, from, two)).status]).toEqual([200, 200, 429]);
  });
});

describe("an agent that pays locked prizes", () => {
  const link = `${SITE}${lockPath(7n, winners)}`;
  const nothingSent = (w: McpWorld) => expect(w.openLock).not.toHaveBeenCalled();

  it("sees who has signed what", async () => {
    expect((await call("check_lock", { link })).structuredContent).toMatchObject({ lock: "7", status: "locked", promisedUsd: "$100.00", canPayNow: true, signaturesOnThisList: 2, winnersInLink: [{ label: "Ada O.", usd: "$70.00", goesTo: G }, { label: "Bo" }], judges: [{ name: "Ife", signed: "this list" }, { name: "Bayo", signed: null }, { name: "Ngozi", signed: "this list" }] });
    const byNumber = await call("check_lock", { link: "7" });
    expect(byNumber.structuredContent).toMatchObject({ canPayNow: false, winnersInLink: null, signaturesOnThisList: null });
    expect(byNumber.content[0].text).toMatch(/ask for the link/);
  });

  // A judge of this entry, 29 December: one judge who signs something else later must not undo it.
  it("pays an agreed list although one judge has changed their mind since", async () => {
    const other = clasp.listHash(7n, [winners[1], winners[0]]);
    const w = world(lockWorld({ ...lock7, votes: [lock7.votes[0], { ...lock7.votes[1], listHex: other, turn: 2 }] }));
    expect((await call("check_lock", { link }, w)).structuredContent).toMatchObject({ canPayNow: true, signaturesOnThisList: 1, judgesAgreedOnThisList: true });
    expect(await call("pay_lock", { link }, w)).toMatchObject({ isError: false, structuredContent: { paid: true } });
  });

  // DeepSeek's review, 29 December: it said "can be paid now" without asking about the price or the money.
  it("doesn't promise a payment the contract would refuse", async () => {
    const poor = await call("check_lock", { link }, world(lockWorld({ ...lock7, held: 1n })));
    expect(poor).toMatchObject({ structuredContent: { canPayNow: false, signaturesOnThisList: 2 } });
    expect(poor.content[0].text).toMatch(/price of XLM fell/);
    const noPrice = lockWorld();
    const w = world({ ...noPrice, ready: async (id, list) => ({ ...(await noPrice.ready(id, list)), stroops: 0n }) });
    expect((await call("check_lock", { link }, w)).structuredContent).toMatchObject({ canPayNow: false });
    expect((await call("pay_lock", { link }, w)).content[0].text).toMatch(/Nothing was sent\. The contract trusts no price/);
    nothingSent(w);
  });

  it("pays exactly the list in the link, once", async () => {
    const w = world();
    const r = await call("pay_lock", { link }, w);
    expect(r).toMatchObject({ isError: false, structuredContent: { paid: true, sentNow: true, run: "1709", receipt: `${SITE}/r/1709` } });
    expect(JSON.parse(vi.mocked(w.openLock).mock.calls[0][0])).toEqual({ action: "open", id: "7", winners: link.split("#w=")[1] });
    const again = world(lockWorld({ ...lock7, state: { kind: "paid", runId: 1709n } }));
    expect(await call("pay_lock", { link }, again)).toMatchObject({ isError: false, structuredContent: { paid: true, sentNow: false, run: "1709" } });
    nothingSent(again);
  });

  // What a manipulated agent would try: keep the link, swap the money's destination or the amounts.
  it.each([
    ["another address", [wallet("Ada O.", 7_000n, W), winners[1]]],
    ["other amounts", [wallet("Ada O.", 6_000n, G), wallet("Bo", 4_000n, W)]],
    ["another name", [wallet("Ada 0.", 7_000n, G), winners[1]]],
  ])("can't pay a list with %s", async (_what, changed) => {
    const w = world();
    const r = await call("pay_lock", { link: `${SITE}${lockPath(7n, changed)}` }, w);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/counts 0 of 2 needed signatures/);
    nothingSent(w);
    expect((await call("check_lock", { link: `${SITE}${lockPath(7n, changed)}` })).structuredContent).toMatchObject({ canPayNow: false, signaturesOnThisList: 0 });
  });

  it("is told what is wrong with a link instead of guessing", async () => {
    const says = async (l: unknown, w = world()) => { const r = await call("pay_lock", { link: l }, w); expect(r.isError).toBe(true); nothingSent(w); return r.content[0].text; };
    expect(await says("7")).toMatch(/no list of winners/);
    expect(await says("https://purse.example/r/7")).toMatch(/must be a lock's link/);
    expect(await says(`${SITE}/lock/7#w=broken`)).toMatch(/can't be read/);
    expect(await says(`${SITE}${lockPath(8n, winners)}`)).toMatch(/no lock with the number 8/);
    expect(await says(`${SITE}${lockPath(7n, [winners[0]])}`)).toMatch(/adds up to \$70\.00, and the lock pays \$100\.00 or nothing/);
    expect(await says(link, world(lockWorld({ ...lock7, state: { kind: "returned" } })))).toMatch(/went back to its sponsor/);
    expect(await says(link, world(lockWorld({ ...lock7, held: 1n })))).toMatch(/price of XLM fell/);
  });

  it("doesn't start paying after it has said that nothing was sent", async () => {
    vi.useFakeTimers();
    try {
      const slow = lockWorld();
      const w = world({ ...slow, ready: async (id, list) => { await new Promise((r) => setTimeout(r, 60_000)); return slow.ready(id, list); } });
      const answer = call("pay_lock", { link }, w);
      await vi.advanceTimersByTimeAsync(56_000);
      expect((await answer).content[0].text).toMatch(/nothing was sent/);
      await vi.advanceTimersByTimeAsync(10_000);
      nothingSent(w);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never calls a payment failed when its answer is lost", async () => {
    const lost = async (openLock: McpWorld["openLock"]) => (await call("pay_lock", { link }, world({ openLock }))).content[0].text;
    expect(await lost(async () => new Response(JSON.stringify({ error: "upstream_error" }), { status: 502 }))).toMatch(/may still go through/);
    expect(await lost(async () => Promise.reject(new Error("socket")))).toMatch(/may still go through/);
    expect(await lost(async () => new Response("<html>", { status: 504 }))).toMatch(/may still go through/);
    expect(await lost(async () => new Response(JSON.stringify({ paid: false, runId: "1710" })))).toMatch(/didn't trust the price.*\/r\/1710/);
    expect(await lost(async () => new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 }))).toMatch(/Nothing was sent/);
  });
});

describe("an agent and a judging in secret", () => {
  const ballot = (cast: boolean[]): Ballot => ({ entries: ["Solar Ledger", "Market Day", "Clinic Queue"].map((label, i) => ({ label, destination: { kind: "muxed", address: G, id: BigInt(i) } })), prizes: [6_000n, 4_000n], top: 10, keysHex: ["1", "2", "3"].map((k) => k.repeat(384)), cast, covered: [false, false, false], leftOut: [false, false, false], leftOutAt: null });
  const soon = Math.floor(Date.now() / 1000) + 86_400;
  const sealed = (cast: boolean[], over: Partial<Lock> = {}) => world({ ...lockWorld({ ...lock7, votes: [], agreedHex: null, agreedAt: null, decideBy: soon, ...over }), getBallot: async () => ballot(cast) });

  it("sees who has scored, never what", async () => {
    const r = await call("check_lock", { link: "7" }, sealed([true, false, true]));
    expect(r.structuredContent).toMatchObject({ decidedBy: "scores in secret", status: "scoring", canPayNow: false, result: null, judges: [{ name: "Ife", scored: true }, { name: "Bayo", scored: false }, { name: "Ngozi", scored: true }] });
    expect(r.content[0].text).toMatch(/2 of 3 judges have scored\. Still to score: Bayo/);
    expect(JSON.stringify(r)).not.toMatch(/keysHex|"total"/);
  });
  it("starts the count when every sheet is in, with nothing to choose", async () => {
    const w = sealed([true, true, true]);
    expect((await call("check_lock", { link: "7" }, w)).structuredContent).toMatchObject({ status: "ready", canPayNow: true });
    // A list in the link changes nothing: the winners come from the scores.
    const r = await call("pay_lock", { link: `${SITE}${lockPath(7n, winners)}` }, w);
    expect(r).toMatchObject({ isError: false, structuredContent: { paid: true, sentNow: true, run: "1709" } });
    expect(JSON.parse(vi.mocked(w.openLock).mock.calls[0][0])).toEqual({ action: "count", id: "7" });
  });
  it("sends nothing while a judge can still score, or when it is too late", async () => {
    const early = sealed([true, true, false]);
    expect((await call("pay_lock", { link: "7" }, early)).content[0].text).toMatch(/Nothing was sent\. 2 of 3 judges have scored/);
    const away = sealed([true, true, false], { decideBy: soon - 90_000 });
    expect((await call("pay_lock", { link: "7" }, away)).content[0].text).toMatch(/Ngozi never scored.*Still needed: Ife, Bayo/);
    const few = sealed([true, false, false], { decideBy: soon - 90_000 });
    expect((await call("pay_lock", { link: "7" }, few)).content[0].text).toMatch(/only go back to the sponsor/);
    for (const w of [early, away, few]) expect(w.openLock).not.toHaveBeenCalled();
  });
  it("gives the totals once it was paid", async () => {
    const run = { ...run1001, entries: run1001.entries.map((e, i) => ({ ...e, label: ["Market Day", "Solar Ledger", "Clinic Queue", "x"][i], destination: { kind: "muxed" as const, address: G, id: [1n, 0n, 2n, 9n][i] }, usdCents: [6_000n, 2_000n, 2_000n, 0n][i] ?? 0n })) } as Run;
    const w = { ...sealed([true, true, true], { state: { kind: "paid", runId: 1709n } }), getRun: async () => run };
    expect((await call("check_lock", { link: "7" }, w)).structuredContent).toMatchObject({ status: "paid", result: [{ place: 1, entry: "Market Day", total: 27, usd: "$60.00" }, { place: 2, entry: "Solar Ledger", total: 15 }, { place: 2, entry: "Clinic Queue", total: 15 }] });
  });
});
