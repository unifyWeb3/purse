import { createPublicKey, verify as ecdsaVerify, createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { ballotKeys, newBallotSecret, sheetLength } from "@purse/client/ballot";
import type { Ballot, Lock } from "@purse/client/clasp";
import { JURY_DEMO_NAME, LOCK_DEMO_NAME } from "../src/lib/lockDemo";
import { listToText } from "../src/lib/lockList";
import { demoJudge, handleLock, LOCK_RATE_LIMIT, type LockOps } from "./lock";
import { createRateLimiter } from "./rateLimit";

const SPONSOR = Keypair.random().publicKey();
const SECRET = Keypair.random().secret();
const WINNERS = [
  { label: "Ada O.", usdCents: 6_000n, destination: { kind: "wallet" as const, address: Keypair.random().publicKey() } },
  { label: "Zainab K.", usdCents: 4_000n, destination: { kind: "wallet" as const, address: Keypair.random().publicKey() } },
];
const KEY = `04${"ab".repeat(64)}`;
const b64 = (n: number) => Buffer.alloc(n, 7).toString("base64url");

const aLock = (over: Partial<Lock> = {}): Lock => ({
  id: 5n,
  sponsor: SPONSOR,
  name: LOCK_DEMO_NAME,
  promisedCents: 10_000n,
  held: 90_000_000n,
  judges: [],
  needed: 2,
  lockedAt: 1_700_000_000,
  decideBy: Math.floor(Date.now() / 1000) + 86_400,
  votes: [],
  agreedHex: null,
  agreedAt: null,
  state: { kind: "locked" },
  ...over,
});

const aBallot = (over: Partial<Ballot> = {}): Ballot => ({
  entries: WINNERS.map(({ label, destination }) => ({ label, destination })),
  prizes: [6_000n, 4_000n],
  top: 10,
  keysHex: ["11", "22", "33"].map((x) => x.repeat(8 * 64)),
  cast: [false, false, false],
  covered: [false, false, false],
  leftOut: [false, false, false],
  leftOutAt: null,
  ...over,
});

/** Fake ops that record every call, so a test can say what must never have been sent. */
function fakeOps(lock: Lock | null = aLock(), over: Partial<LockOps> = {}) {
  const ops = {
    sponsor: SPONSOR,
    getLock: vi.fn(async () => lock),
    start: vi.fn(async () => ({ id: 9n, txHash: "h-start" })),
    cosign: vi.fn(async () => ({ txHash: "h-cosign" })),
    sign: vi.fn(async () => ({ txHash: "h-sign" })),
    open: vi.fn(async () => ({ paid: true, runId: 77n, txHash: "h-open" })),
    giveBack: vi.fn(async () => ({ stroops: 123n, txHash: "h-back" })),
    hasFunds: vi.fn(async () => true),
    getBallot: vi.fn(async (): Promise<Ballot | null> => aBallot()),
    startSealed: vi.fn(async () => ({ id: 109n, txHash: "h-start" })),
    castDemo: vi.fn(async () => ({ txHash: "h-demo" })),
    cast: vi.fn(async () => ({ txHash: "h-cast" })),
    cover: vi.fn(async () => ({ txHash: "h-cover" })),
    leaveOut: vi.fn(async () => ({ txHash: "h-left" })),
    count: vi.fn(async () => ({ paid: true, runId: 88n, txHash: "h-count" })),
    ...over,
  };
  return ops satisfies LockOps;
}

const limiter = () => createRateLimiter(LOCK_RATE_LIMIT);
const post = (body: unknown) => new Request("http://localhost/api/lock", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
const call = (body: unknown, ops: LockOps | null, over: { limiter?: ReturnType<typeof limiter> } = {}) =>
  handleLock(post(body), { env: { DEMO_ORGANIZER_SECRET: SECRET }, limiter: over.limiter ?? limiter(), socketAddress: "1.2.3.4", ops });
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

afterEach(() => vi.restoreAllMocks());

describe("/api/lock request checks", () => {
  it("takes POST only", async () => {
    const res = await handleLock(new Request("http://localhost/api/lock"), { env: {}, limiter: limiter(), ops: fakeOps() });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("stops a flood with 429 before it reads anything", async () => {
    const ops = fakeOps();
    const tight = createRateLimiter({ limit: 1, windowMs: 60_000 });
    expect((await call({ action: "back", id: "5" }, ops, { limiter: tight })).status).not.toBe(429);
    const res = await call({ action: "back", id: "5" }, ops, { limiter: tight });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(ops.getLock).toHaveBeenCalledTimes(1);
  });

  it("says the demo is unavailable when there is no usable secret", async () => {
    const res = await handleLock(post({ action: "start", key: KEY }), { env: {}, limiter: limiter(), ops: null });
    expect(res.status).toBe(503);
    expect(await errorOf(res)).toBe("demo_unavailable");
  });

  it("refuses text that is not JSON, JSON that is not an object, and a body that is too large", async () => {
    const ops = fakeOps();
    for (const bad of ["{nope", "null", "12"]) expect(await errorOf(await call(bad, ops))).toBe("invalid_json");
    const big = await call(JSON.stringify({ action: "back", id: "5", pad: "x".repeat(25_000) }), ops);
    expect(big.status).toBe(413);
    expect(ops.getLock).not.toHaveBeenCalled();
  });

  it("refuses an id that is not a plain positive number, and an unknown action", async () => {
    const ops = fakeOps();
    for (const id of [undefined, 5, "0", "-1", "05", "1e3", "5 ", "9".repeat(20)]) expect((await call({ action: "back", id }, ops)).status).toBe(400);
    expect(await errorOf(await call({ action: "explode", id: "5" }, ops))).toBe("bad_request");
    expect(ops.giveBack).not.toHaveBeenCalled();
  });

  it("says an unknown lock is not found", async () => {
    const res = await call({ action: "sign", id: "5" }, fakeOps(null));
    expect(res.status).toBe(404);
  });
});

describe("start", () => {
  it("refuses a key that is not an uncompressed P-256 point in hex, before spending anything", async () => {
    const ops = fakeOps();
    for (const key of [undefined, 5, "04ab", `03${"ab".repeat(64)}`, `04${"AB".repeat(64)}`, `04${"ab".repeat(65)}`]) {
      expect(await errorOf(await call({ action: "start", key }, ops))).toBe("bad_key");
    }
    expect(ops.hasFunds).not.toHaveBeenCalled();
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("makes no lock when the demo sponsor is low on funds", async () => {
    const ops = fakeOps(null, { hasFunds: vi.fn(async () => false) });
    const res = await call({ action: "start", key: KEY }, ops);
    expect(res.status).toBe(503);
    expect(await errorOf(res)).toBe("demo_low_funds");
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("makes the lock for the visitor's key and answers with its id as text", async () => {
    const ops = fakeOps(null);
    const res = await call({ action: "start", key: KEY }, ops);
    expect(await res.json()).toEqual({ id: "9", txHash: "h-start" });
    expect(ops.start).toHaveBeenCalledWith(KEY);
  });
});

describe("cosign", () => {
  it("speaks only in our own demo locks", async () => {
    for (const lock of [aLock({ sponsor: Keypair.random().publicKey() }), aLock({ name: "Someone else's event" })]) {
      const ops = fakeOps(lock);
      const res = await call({ action: "cosign", id: "5" }, ops);
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe("not_a_demo_lock");
      expect(ops.cosign).not.toHaveBeenCalled();
    }
  });

  it("does not sign twice for the same demo judge", async () => {
    const ops = fakeOps(aLock({ votes: [{ judge: 0, listHex: "00".repeat(32), turn: 1, at: 1 }] }));
    const res = await call({ action: "cosign", id: "5" }, ops);
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toBe("already_signed");
    expect(ops.cosign).not.toHaveBeenCalled();
  });

  it("signs once in a demo lock that is still open", async () => {
    const ops = fakeOps();
    expect(await (await call({ action: "cosign", id: "5" }, ops)).json()).toEqual({ txHash: "h-cosign" });
  });

  it("does nothing in a lock that was already paid", async () => {
    const ops = fakeOps(aLock({ state: { kind: "paid", runId: 1n } }));
    expect(await errorOf(await call({ action: "cosign", id: "5" }, ops))).toBe("not_locked");
    expect(ops.cosign).not.toHaveBeenCalled();
  });
});

describe("sign", () => {
  const assertion = { authenticatorData: b64(37), clientData: b64(100), signature: b64(64) };
  const good = { action: "sign", id: "5", judge: 2, turn: 1, list: "ab".repeat(32), assertion };

  it("passes the exact bytes through", async () => {
    const ops = fakeOps();
    const res = await call(good, ops);
    expect(await res.json()).toEqual({ txHash: "h-sign" });
    const sent = vi.mocked(ops.sign).mock.calls[0] as unknown as [{ id: bigint; judge: number; listHex: string; turn: number; assertion: Record<string, Uint8Array> }];
    const p = sent[0];
    expect(p.id).toBe(5n);
    expect([p.judge, p.turn, p.listHex]).toEqual([2, 1, "ab".repeat(32)]);
    expect(Buffer.from(p.assertion.authenticatorData)).toEqual(Buffer.alloc(37, 7));
    expect(Buffer.from(p.assertion.clientData)).toEqual(Buffer.alloc(100, 7));
    expect(Buffer.from(p.assertion.signature)).toEqual(Buffer.alloc(64, 7));
  });

  it("refuses malformed fields without sending anything", async () => {
    const ops = fakeOps();
    const bad: Record<string, unknown>[] = [
      { ...good, judge: -1 },
      { ...good, judge: 9 },
      { ...good, judge: 1.5 },
      { ...good, judge: "1" },
      { ...good, turn: 1_000_001 },
      { ...good, turn: undefined },
      { ...good, list: "AB".repeat(32) },
      { ...good, list: "ab".repeat(31) },
      { ...good, list: undefined },
      { ...good, assertion: undefined },
      { ...good, assertion: { ...assertion, signature: b64(63) } },
      { ...good, assertion: { ...assertion, signature: b64(65) } },
      { ...good, assertion: { ...assertion, authenticatorData: b64(36) } },
      { ...good, assertion: { ...assertion, authenticatorData: b64(1_025) } },
      { ...good, assertion: { ...assertion, clientData: b64(79) } },
      { ...good, assertion: { ...assertion, clientData: "not base64 !!" } },
      { ...good, assertion: { ...assertion, clientData: 5 } },
    ];
    for (const body of bad) expect(await errorOf(await call(body, ops))).toBe("bad_request");
    expect(ops.sign).not.toHaveBeenCalled();
  });

  it("does not deliver for a lock that is no longer locked", async () => {
    const ops = fakeOps(aLock({ state: { kind: "returned" } }));
    expect((await call(good, ops)).status).toBe(409);
    expect(ops.sign).not.toHaveBeenCalled();
  });
});

describe("open", () => {
  it("pays a list that adds up to the promise", async () => {
    const ops = fakeOps();
    const res = await call({ action: "open", id: "5", winners: listToText(WINNERS) }, ops);
    expect(await res.json()).toEqual({ paid: true, runId: "77", txHash: "h-open" });
    expect(ops.open).toHaveBeenCalledWith(5n, WINNERS);
  });

  it("refuses a list whose total differs from the promise, or that is damaged or missing", async () => {
    const ops = fakeOps(aLock({ promisedCents: 10_001n }));
    expect(await errorOf(await call({ action: "open", id: "5", winners: listToText(WINNERS) }, ops))).toBe("bad_list");
    for (const winners of [undefined, 5, "", "!!!", listToText(WINNERS).slice(0, -6)]) {
      expect(await errorOf(await call({ action: "open", id: "5", winners }, fakeOps()))).toBe("bad_list");
    }
    expect(ops.open).not.toHaveBeenCalled();
  });

  it("does nothing for a lock that isn't locked", async () => {
    for (const state of [{ kind: "paid", runId: 1n }, { kind: "returned" }] as const) {
      const ops = fakeOps(aLock({ state }));
      const res = await call({ action: "open", id: "5", winners: listToText(WINNERS) }, ops);
      expect(res.status).toBe(409);
      expect(await errorOf(res)).toBe("not_locked");
      expect(ops.open).not.toHaveBeenCalled();
    }
  });
});

describe("back", () => {
  it("is refused before the deadline while the lock is still locked", async () => {
    const ops = fakeOps();
    const res = await call({ action: "back", id: "5" }, ops);
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toBe("still_locked");
    expect(ops.giveBack).not.toHaveBeenCalled();
  });

  it("is refused when nothing is left in the lock, whatever its state", async () => {
    for (const lock of [aLock({ held: 0n }), aLock({ held: 0n, decideBy: 1 })]) {
      const ops = fakeOps(lock);
      expect(await errorOf(await call({ action: "back", id: "5" }, ops))).toBe("nothing_left");
      expect(ops.giveBack).not.toHaveBeenCalled();
    }
  });

  it("is allowed after the deadline", async () => {
    const ops = fakeOps(aLock({ decideBy: 1 }));
    expect(await (await call({ action: "back", id: "5" }, ops)).json()).toEqual({ stroops: "123", txHash: "h-back" });
  });

  it("is allowed after the lock was paid, to return what the cushion left", async () => {
    const ops = fakeOps(aLock({ state: { kind: "paid", runId: 3n } }));
    expect((await call({ action: "back", id: "5" }, ops)).status).toBe(200);
    expect(ops.giveBack).toHaveBeenCalledWith(5n);
  });
});

describe("failures", () => {
  const open = { action: "open", id: "5", winners: listToText(WINNERS) };

  it("answers 422 when the contract refuses, and 502 for anything else", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const refused = fakeOps(aLock(), { open: vi.fn(async () => Promise.reject(new Error("HostError: Error(Contract, #5)"))) });
    expect((await call(open, refused)).status).toBe(422);
    const simulated = fakeOps(aLock(), { open: vi.fn(async () => Promise.reject(new Error("Transaction simulation failed"))) });
    expect((await call(open, simulated)).status).toBe(422);
    const unknown = fakeOps(aLock(), { open: vi.fn(async () => Promise.reject(new Error("socket hang up"))) });
    const res = await call(open, unknown);
    expect(res.status).toBe(502);
    expect(await errorOf(res)).toBe("upstream_error");
  });

  it("never lets a secret reach the reply or the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const leaky = fakeOps(aLock(), { open: vi.fn(async () => Promise.reject(new Error(`boom with ${SECRET} inside`))), getLock: vi.fn(async () => aLock()) });
    const res = await call(open, leaky);
    expect(await res.text()).not.toContain(SECRET);
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);
    // The same for a contract refusal and for a failure before the lock is even read.
    const early = fakeOps(null, { getLock: vi.fn(async () => Promise.reject(new Error(`rpc down ${SECRET}`))) });
    expect(await (await call(open, early)).text()).not.toContain(SECRET);
  });
});

describe("the demo judges", () => {
  const challenge = Uint8Array.from({ length: 32 }, (_, i) => i);

  it("have the same key on every instance with the same secret, and another key with another secret or name", () => {
    expect(demoJudge("Ife", SECRET).keyHex).toBe(demoJudge("Ife", SECRET).keyHex);
    expect(demoJudge("Ife", SECRET).keyHex).not.toBe(demoJudge("Ife", Keypair.random().secret()).keyHex);
    expect(demoJudge("Ife", SECRET).keyHex).not.toBe(demoJudge("Bayo", SECRET).keyHex);
    expect(demoJudge("Ife", SECRET).keyHex).toMatch(/^04[0-9a-f]{128}$/);
  });

  it("approve with a signature that node:crypto verifies against the public key and the challenge", () => {
    const judge = demoJudge("Ife", SECRET);
    const { authenticatorData, clientData, signature } = judge.approve(challenge);
    const point = Buffer.from(judge.keyHex, "hex");
    const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
    // WebAuthn signs the authenticator data followed by the hash of the client data.
    const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]);
    expect(signature.length).toBe(64);
    expect(ecdsaVerify("sha256", signed, { key, dsaEncoding: "ieee-p1363" }, signature)).toBe(true);
    // The client data carries the challenge, which is what the contract checks it against.
    expect(JSON.parse(clientData.toString()).challenge).toBe(Buffer.from(challenge).toString("base64url"));
    expect(authenticatorData.length).toBeGreaterThanOrEqual(37);
  });

  it("do not verify for another challenge or another judge", () => {
    const judge = demoJudge("Ife", SECRET);
    const other = demoJudge("Bayo", SECRET);
    const { authenticatorData, clientData, signature } = judge.approve(challenge);
    const point = Buffer.from(other.keyHex, "hex");
    const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
    const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]);
    expect(ecdsaVerify("sha256", signed, { key, dsaEncoding: "ieee-p1363" }, signature)).toBe(false);
    expect(JSON.parse(judge.approve(Uint8Array.from(challenge).reverse()).clientData.toString()).challenge).not.toBe(JSON.parse(clientData.toString()).challenge);
  });
});

describe("/api/lock for a judging in secret", () => {
  const demo = () => aLock({ name: JURY_DEMO_NAME });
  const assertion = { authenticatorData: b64(37), clientData: b64(100), signature: b64(64) };
  const sheet = b64(sheetLength(2, 10));

  it("starts a demo only for keys somebody has proven, with their passkey", async () => {
    const good = ballotKeys(newBallotSecret(), KEY, 8);
    const ops = fakeOps();
    const res = await call({ action: "start_sealed", key: KEY, keys: good.keysHex, proof: good.proofHex }, ops);
    expect(await res.json()).toEqual({ id: "109", txHash: "h-start" });
    const other = ballotKeys(newBallotSecret(), KEY, 8);
    for (const [key, keys, proof] of [[KEY, good.keysHex, other.proofHex], [`04${"cd".repeat(64)}`, good.keysHex, good.proofHex], [KEY, good.keysHex.slice(128), good.proofHex], [KEY, "", ""], ["04", good.keysHex, good.proofHex]])
      expect(await errorOf(await call({ action: "start_sealed", key, keys, proof }, ops))).toBe("bad_key");
    expect(ops.startSealed).toHaveBeenCalledTimes(1);
  });

  it("delivers a judge's sheet for any lock, whole and once", async () => {
    const ops = fakeOps();
    expect((await call({ action: "cast", id: "5", judge: 1, sheet, assertion }, ops)).status).toBe(200);
    expect(ops.cast).toHaveBeenCalledWith(expect.objectContaining({ id: 5n, judge: 1 }));
    for (const bad of [{ judge: 3 }, { judge: -1 }, { sheet: b64(sheetLength(2, 10) - 1) }, { sheet: b64(sheetLength(3, 10)) }, { assertion: {} }, { sheet: 7 }])
      expect(await errorOf(await call({ action: "cast", id: "5", judge: 1, sheet, assertion, ...bad }, ops))).toBe("bad_request");
    const again = fakeOps(aLock(), { getBallot: async () => aBallot({ cast: [false, true, false] }) });
    expect(await errorOf(await call({ action: "cast", id: "5", judge: 1, sheet, assertion }, again))).toBe("already_scored");
    expect(ops.cast).toHaveBeenCalledTimes(1);
    expect(again.cast).not.toHaveBeenCalled();
  });

  it("plays its own two judges in its own demo locks, and nobody else anywhere", async () => {
    const ops = fakeOps(demo());
    expect((await call({ action: "cast_demo", id: "5", judge: 0 }, ops)).status).toBe(200);
    expect(await errorOf(await call({ action: "cast_demo", id: "5", judge: 2 }, ops))).toBe("not_a_demo_lock");
    const theirs = fakeOps(aLock({ name: JURY_DEMO_NAME, sponsor: Keypair.random().publicKey() }));
    const named = fakeOps(aLock());
    for (const o of [theirs, named]) {
      expect(await errorOf(await call({ action: "cast_demo", id: "5", judge: 0 }, o))).toBe("not_a_demo_lock");
      expect(o.castDemo).not.toHaveBeenCalled();
    }
  });

  it("counts and covers for whoever asks, because the contract decides", async () => {
    const ops = fakeOps();
    expect(await (await call({ action: "count", id: "5" }, ops)).json()).toEqual({ paid: true, runId: "88", txHash: "h-count" });
    expect((await call({ action: "cover", id: "5", judge: 0, cover: b64(448) }, ops)).status).toBe(200);
    expect(await errorOf(await call({ action: "cover", id: "5", judge: 0, cover: b64(447) }, ops))).toBe("bad_request");
    const plain = fakeOps(aLock(), { getBallot: async () => null });
    expect(await errorOf(await call({ action: "count", id: "5" }, plain))).toBe("bad_request");
    const early = fakeOps(aLock(), { count: async () => { throw new Error("HostError: not every judge has scored"); } });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await errorOf(await call({ action: "count", id: "5" }, early))).toBe("contract_refused");
  });

  it("has silent judges left out only when their time is up and enough others are there", async () => {
    const late = aLock({ decideBy: Math.floor(Date.now() / 1000) - 3 * 86_400 });
    const held = aBallot({ cast: [true, true, true, false], covered: [true, true, false, false] });
    const ops = fakeOps(late, { getBallot: async () => held });
    expect(await (await call({ action: "leave_out", id: "5" }, ops)).json()).toEqual({ txHash: "h-left" });
    const early = fakeOps(aLock(), { getBallot: async () => held });
    expect(await errorOf(await call({ action: "leave_out", id: "5" }, early))).toBe("still_time");
    expect(early.leaveOut).not.toHaveBeenCalled();
  });

  it("takes a large body for a sheet and for nothing else", async () => {
    const filler = "x".repeat(30_000);
    const ops = fakeOps();
    expect(await errorOf(await call({ action: "sign", id: "5", filler }, ops))).toBe("too_large");
    expect(await errorOf(await call({ action: "cast", id: "5", filler }, ops))).toBe("bad_request");
    expect(await errorOf(await call({ action: "cast", id: "5", filler: filler.repeat(3) }, ops))).toBe("too_large");
  });
});
