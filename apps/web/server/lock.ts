import { createECDH, createHash, createPrivateKey, sign as ecdsa } from "node:crypto";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { areProven, ballotKeys, sealSheet, sheetChallenge, sheetLength, type BallotKeys } from "@purse/client/ballot";
import { ClaspClient, freeAfter, rawSignature, type Assertion, type Ballot, type Lock } from "@purse/client/clasp";
import { PurseClient, type NewEntry } from "@purse/client";
import { deployment } from "../src/deployment";
import { fundWithTestXlm } from "../src/lib/friendbot";
import { listFromText, listTotal } from "../src/lib/lockList";
import { CODE_ENTRIES } from "../src/lib/ballotSecrets";
import { JURY_DEMO_NAME, JURY_DEMO_PRIZES, JURY_DEMO_TOP, juryDemoEntries, LOCK_DEMO_CENTS, LOCK_DEMO_DAYS, LOCK_DEMO_JUDGES, LOCK_DEMO_NAME, lockDemoWinners, VISITOR } from "../src/lib/lockDemo";
import { quoteStroops } from "../src/lib/format";
import { canLeaveOut } from "../src/lib/sealedView";
import { describeError, hasDemoFunds, inTurn } from "./demo";
import { clientIp, createRateLimiter, type RateLimiter } from "./rateLimit";

/**
 * /api/lock. Two jobs. It makes the demo locks and plays their two demo judges. And for any lock it
 * delivers what needs nobody's authority: a judge's passkey approval, a sealed sheet, a payment the
 * judges have already decided, the money going back. We only pay the fee: the contract decides.
 *
 * A sheet arrives here sealed, and this server can't open it. In our own demo it knows the other two
 * sheets, so it could work the visitor's scores out from the totals. The page says so.
 */
export const LOCK_RATE_LIMIT = { limit: 30, windowMs: 10 * 60_000 } as const;
/** For everybody together: each demo lock ties up about 1,000 test XLM for a day, and each delivery costs a fee. */
export const LOCK_START_LIMIT = { limit: 40, windowMs: 60 * 60_000 } as const;
export const LOCK_DELIVERY_LIMIT = { limit: 240, windowMs: 60 * 60_000 } as const;
const starts = createRateLimiter(LOCK_START_LIMIT);
const deliveries = createRateLimiter(LOCK_DELIVERY_LIMIT);
const MAX_BODY = 24_000;
/** A sheet for 16 entries is 35 KB, and a third more as text. */
const MAX_SHEET_BODY = 60_000;
/** Room for the price to fall while the judges decide. What is left goes back to the sponsor. */
const CUSHION_PERCENT = 110n;

const json = (status: number, body: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

/** A demo judge's passkey, in software. It comes from the server's own secret, so every instance has the same two judges. */
export function demoJudge(name: string, secret: string) {
  const d = createHash("sha256").update(`purse demo judge ${name} ${secret}`).digest();
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(d);
  const point = ecdh.getPublicKey();
  const b64 = (b: Buffer) => b.toString("base64url");
  const key = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: b64(d), x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)) } });
  return {
    keyHex: point.toString("hex"),
    approve(challenge: Uint8Array): Assertion {
      const clientData = Buffer.from(`{"type":"webauthn.get","challenge":"${Buffer.from(challenge).toString("base64url")}","origin":"purse demo judge, no browser"}`);
      const authenticatorData = Buffer.concat([createHash("sha256").update("purse demo judge").digest(), Buffer.from([0x05, 0, 0, 0, 0])]);
      const signature = rawSignature(ecdsa("sha256", Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]), key));
      return { authenticatorData, clientData, signature };
    },
  };
}

export interface LockOps {
  sponsor: string;
  getLock(id: bigint): Promise<Lock | null>;
  start(visitorKeyHex: string): Promise<{ id: bigint; txHash: string }>;
  cosign(id: bigint, lock: Lock): Promise<{ txHash: string }>;
  sign(p: { id: bigint; judge: number; listHex: string; turn: number; assertion: Assertion }): Promise<{ txHash: string }>;
  open(id: bigint, winners: NewEntry[]): Promise<{ paid: boolean; runId: bigint; txHash: string }>;
  getBallot(id: bigint): Promise<Ballot | null>;
  startSealed(visitorKeyHex: string, visitor: BallotKeys): Promise<{ id: bigint; txHash: string }>;
  /** Seals and hands in the scores of one of our two demo judges. */
  castDemo(id: bigint, judge: number, ballot: Ballot): Promise<{ txHash: string }>;
  cast(p: { id: bigint; judge: number; sheet: Uint8Array; assertion: Assertion }): Promise<{ txHash: string }>;
  cover(id: bigint, judge: number, cover: Uint8Array): Promise<{ txHash: string }>;
  leaveOut(id: bigint): Promise<{ txHash: string }>;
  count(id: bigint): Promise<{ paid: boolean; runId: bigint; txHash: string }>;
  giveBack(id: bigint): Promise<{ stroops: bigint; txHash: string }>;
  hasFunds(): Promise<boolean>;
}

const signWith = (key: Keypair) => (transaction: string) => {
  const tx = TransactionBuilder.fromXDR(transaction, deployment.networkPassphrase);
  tx.sign(key);
  return { signedTxXdr: tx.toXDR() };
};

let courier: Promise<ClaspClient> | null = null;
/** An account from the testnet faucet that only pays fees. */
function feeOnly(): Promise<ClaspClient> {
  courier ??= (async () => {
    const key = Keypair.random();
    if (!(await fundWithTestXlm(key.publicKey()))) throw new Error("the testnet faucet didn't answer");
    return new ClaspClient({ publicKey: key.publicKey(), signTransaction: signWith(key), resendRejected: true, timeoutInSeconds: 40 });
  })();
  courier.catch(() => (courier = null));
  return courier;
}

let lastDelivery: Promise<unknown> = Promise.resolve();
/** One account, one transaction at a time. */
function deliver<T>(send: (clasp: ClaspClient) => Promise<T>): Promise<T> {
  const run = async () => send(await feeOnly());
  const next = lastDelivery.then(run, run);
  lastDelivery = next.catch(() => undefined);
  return next;
}

export function createLockOps(secret: string): LockOps | null {
  let sponsor: Keypair;
  try {
    sponsor = Keypair.fromSecret(secret);
  } catch {
    return null;
  }
  const judges = LOCK_DEMO_JUDGES.slice(0, VISITOR).map((name) => demoJudge(name, secret));
  const own = new ClaspClient({ publicKey: sponsor.publicKey(), signTransaction: signWith(sponsor), resendRejected: true, timeoutInSeconds: 40 });
  return {
    sponsor: sponsor.publicKey(),
    getLock: (id) => own.getLock(id),
    getBallot: (id) => own.getBallot(id),
    async startSealed(visitorKeyHex, visitor) {
      const rate = await new PurseClient().getRate();
      if (rate.status !== "fresh") throw new Error("Purse trusts no price right now");
      const promise = JURY_DEMO_PRIZES.reduce((a, b) => a + b, 0n);
      const demo = judges.map((j, i) => ({ name: LOCK_DEMO_JUDGES[i], keyHex: j.keyHex, ...ballotKeys(demoSecret(secret, i, visitor.keysHex), j.keyHex, CODE_ENTRIES) }));
      return inTurn(() =>
        own.lockSealed({
          sponsor: sponsor.publicKey(),
          name: JURY_DEMO_NAME,
          judges: [...demo, { name: LOCK_DEMO_JUDGES[VISITOR], keyHex: visitorKeyHex, ...visitor }],
          needed: 2,
          decideBy: Math.floor(Date.now() / 1000) + LOCK_DEMO_DAYS * 86_400,
          stroops: (quoteStroops(promise, rate.proof.medianPrice) * CUSHION_PERCENT) / 100n,
          entries: juryDemoEntries(),
          prizes: JURY_DEMO_PRIZES,
          top: JURY_DEMO_TOP,
        }),
      );
    },
    castDemo(id, judge, ballot) {
      const secretHex = demoSecret(secret, judge, ballot.keysHex[VISITOR]);
      // Made up, but always the same for this lock: other scores under the same secret would show the difference.
      const scores = ballot.entries.map((_, e) => 3 + (createHash("sha256").update(`scores ${secretHex} ${e}`).digest()[0] % 8));
      const seat = own.seat(id, judge, ballot);
      const sheet = sealSheet(seat, secretHex, scores);
      return deliver((clasp) => clasp.cast({ id, judge, sheet, assertion: judges[judge].approve(sheetChallenge(seat, sheet)) }));
    },
    cast: (p) => deliver((clasp) => clasp.cast(p)),
    cover: (id, judge, cover) => deliver((clasp) => clasp.cover(id, judge, cover)),
    leaveOut: (id) => deliver((clasp) => clasp.leaveOut(id)),
    count: (id) => deliver((clasp) => clasp.count(id)),
    async start(visitorKeyHex) {
      const rate = await new PurseClient().getRate();
      if (rate.status !== "fresh") throw new Error("Purse trusts no price right now");
      const keys = [...judges.map((j) => j.keyHex), visitorKeyHex];
      return inTurn(() =>
        own.lock({
          sponsor: sponsor.publicKey(),
          name: LOCK_DEMO_NAME,
          promisedCents: LOCK_DEMO_CENTS,
          judges: LOCK_DEMO_JUDGES.map((name, i) => ({ name, keyHex: keys[i] })),
          needed: 2,
          decideBy: Math.floor(Date.now() / 1000) + LOCK_DEMO_DAYS * 86_400,
          stroops: (quoteStroops(LOCK_DEMO_CENTS, rate.proof.medianPrice) * CUSHION_PERCENT) / 100n,
        }),
      );
    },
    cosign(id, lock) {
      const listHex = own.listHash(id, lockDemoWinners());
      const turn = (lock.votes.find((v) => v.judge === 0)?.turn ?? 0) + 1;
      return deliver((clasp) => clasp.sign({ id, judge: 0, listHex, turn, assertion: judges[0].approve(own.challenge(id, 0, listHex, turn)) }));
    },
    sign: (p) => deliver((clasp) => clasp.sign(p)),
    open: (id, winners) => deliver((clasp) => clasp.open(id, winners)),
    giveBack: (id) => deliver((clasp) => clasp.giveBack(id)),
    hasFunds: () => hasDemoFunds(sponsor.publicKey()),
  };
}

/** A demo judge's ballot secret for one lock. It comes from the visitor's own fresh keys, so it is never used twice. */
const demoSecret = (secret: string, judge: number, visitorKeysHex: string): string => createHash("sha256").update(`purse demo ballot ${judge} ${visitorKeysHex} ${secret}`).digest("hex");

const assertionOf = (v: unknown): Assertion | null => {
  const a = (v ?? {}) as Record<string, unknown>;
  const authenticatorData = bytesOf(a.authenticatorData, 37, 1_024);
  const clientData = bytesOf(a.clientData, 80, 1_024);
  const signature = bytesOf(a.signature, 64, 64);
  return authenticatorData && clientData && signature ? { authenticatorData, clientData, signature } : null;
};

const wholeNumber = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const idOf = (v: unknown): bigint | null => (typeof v === "string" && /^[1-9]\d{0,18}$/.test(v) ? BigInt(v) : null);
const bytesOf = (v: unknown, min: number, max: number): Uint8Array | null => {
  if (typeof v !== "string" || !/^[\w-]+$/.test(v)) return null;
  const b = Buffer.from(v, "base64url");
  return b.length >= min && b.length <= max ? Uint8Array.from(b) : null;
};

let sharedOps: { secret: string; ops: LockOps | null } | null = null;

export async function handleLock(request: Request, deps: { env: { DEMO_ORGANIZER_SECRET?: string }; limiter: RateLimiter; socketAddress?: string | null; ops?: LockOps | null }): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST" });
  const verdict = deps.limiter.check(clientIp(request.headers, deps.socketAddress));
  if (!verdict.ok) return json(429, { error: "rate_limited", retryAfterSec: verdict.retryAfterSec }, { "retry-after": String(verdict.retryAfterSec) });
  const secret = (deps.env.DEMO_ORGANIZER_SECRET ?? "").trim();
  if (sharedOps?.secret !== secret) sharedOps = { secret, ops: secret ? createLockOps(secret) : null };
  const ops = deps.ops ?? sharedOps.ops;
  if (!ops) return json(503, { error: "demo_unavailable" });

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_SHEET_BODY) return json(413, { error: "too_large" });
    body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== "object") throw new Error("body");
    if (raw.length > MAX_BODY && body.action !== "cast") return json(413, { error: "too_large" });
  } catch {
    return json(400, { error: "invalid_json" });
  }

  try {
    if (body.action === "start") {
      if (typeof body.key !== "string" || !/^04[0-9a-f]{128}$/.test(body.key)) return json(400, { error: "bad_key" });
      if (!starts.check("everyone").ok) return json(429, { error: "demo_busy" });
      if (!(await ops.hasFunds())) return json(503, { error: "demo_low_funds" });
      const { id, txHash } = await ops.start(body.key);
      return json(200, { id: id.toString(), txHash });
    }

    if (body.action === "start_sealed") {
      const { key, keys, proof } = body;
      if (typeof key !== "string" || !/^04[0-9a-f]{128}$/.test(key) || typeof keys !== "string" || !new RegExp(`^[0-9a-f]{${128 * CODE_ENTRIES}}$`).test(keys) || typeof proof !== "string" || !/^[0-9a-f]{192}$/.test(proof)) return json(400, { error: "bad_key" });
      if (!areProven({ keysHex: keys, proofHex: proof }, key)) return json(400, { error: "bad_key" });
      if (!starts.check("everyone").ok) return json(429, { error: "demo_busy" });
      if (!(await ops.hasFunds())) return json(503, { error: "demo_low_funds" });
      const { id, txHash } = await ops.startSealed(key, { keysHex: keys, proofHex: proof });
      return json(200, { id: id.toString(), txHash });
    }

    const id = idOf(body.id);
    if (id === null) return json(400, { error: "bad_request" });
    const lock = await ops.getLock(id);
    if (!lock) return json(404, { error: "lock_not_found" });

    if (!deliveries.check("everyone").ok) return json(429, { error: "demo_busy" });
    if (body.action === "back") {
      if (lock.held === 0n) return json(409, { error: "nothing_left" });
      if (lock.state.kind === "locked" && Date.now() / 1000 <= freeAfter(lock)) return json(409, { error: "still_locked" });
      const { stroops, txHash } = await ops.giveBack(id);
      return json(200, { stroops: stroops.toString(), txHash });
    }
    if (lock.state.kind !== "locked") return json(409, { error: "not_locked" });

    if (body.action === "cast" || body.action === "cast_demo" || body.action === "cover" || body.action === "leave_out" || body.action === "count") {
      const ballot = await ops.getBallot(id);
      if (!ballot) return json(400, { error: "bad_request" });
      if (body.action === "count") {
        const { paid, runId, txHash } = await ops.count(id);
        return json(200, { paid, runId: runId.toString(), txHash });
      }
      if (body.action === "leave_out") return canLeaveOut(lock, ballot, Date.now() / 1000) ? json(200, await ops.leaveOut(id)) : json(409, { error: "still_time" });
      const judge = wholeNumber(body.judge, ballot.cast.length - 1);
      if (judge === null) return json(400, { error: "bad_request" });
      if (body.action === "cast_demo") {
        // Our demo judges only ever score in our own demo locks.
        if (lock.sponsor !== ops.sponsor || lock.name !== JURY_DEMO_NAME || judge === VISITOR) return json(403, { error: "not_a_demo_lock" });
        if (ballot.cast[judge]) return json(409, { error: "already_scored" });
        return json(200, await ops.castDemo(id, judge, ballot));
      }
      if (body.action === "cast") {
        if (ballot.cast[judge]) return json(409, { error: "already_scored" });
        const length = sheetLength(ballot.entries.length, ballot.top);
        const sheet = bytesOf(body.sheet, length, length);
        const assertion = assertionOf(body.assertion);
        if (!sheet || !assertion) return json(400, { error: "bad_request" });
        return json(200, await ops.cast({ id, judge, sheet, assertion }));
      }
      if (ballot.covered[judge]) return json(409, { error: "already_scored" });
      const cover = bytesOf(body.cover, 224 * ballot.entries.length, 224 * ballot.entries.length);
      return cover ? json(200, await ops.cover(id, judge, cover)) : json(400, { error: "bad_request" });
    }
    if (body.action === "cosign") {
      // Our demo judges only ever speak in our own demo locks, and only for the list the page shows.
      if (lock.sponsor !== ops.sponsor || lock.name !== LOCK_DEMO_NAME) return json(403, { error: "not_a_demo_lock" });
      if (lock.votes.some((v) => v.judge === 0)) return json(409, { error: "already_signed" });
      return json(200, await ops.cosign(id, lock));
    }
    if (body.action === "sign") {
      const judge = wholeNumber(body.judge, 8);
      const turn = wholeNumber(body.turn, 1_000_000);
      const assertion = assertionOf(body.assertion);
      const listHex = typeof body.list === "string" && /^[0-9a-f]{64}$/.test(body.list) ? body.list : null;
      if (judge === null || turn === null || !listHex || !assertion) return json(400, { error: "bad_request" });
      // One signature per judge and list is enough, and the only one we pay for.
      if (lock.votes.some((v) => v.judge === judge && v.listHex === listHex)) return json(409, { error: "already_signed" });
      return json(200, await ops.sign({ id, judge, listHex, turn, assertion }));
    }
    if (body.action === "open") {
      const winners = listFromText(typeof body.winners === "string" ? body.winners : null);
      if (!winners || listTotal(winners) !== lock.promisedCents) return json(400, { error: "bad_list" });
      const { paid, runId, txHash } = await ops.open(id, winners);
      return json(200, { paid, runId: runId.toString(), txHash });
    }
    return json(400, { error: "bad_request" });
  } catch (e) {
    console.error(`[lock] ${new Date().toISOString()} ${String(body.action).slice(0, 12)} failed (request ${request.headers.get("x-vercel-id") ?? "local"}): ${describeError(e)}`);
    // A refusal comes from simulating the call, before anything is sent. Anything else is unknown.
    return /HostError|simulation/i.test(describeError(e)) ? json(422, { error: "contract_refused" }) : json(502, { error: "upstream_error" });
  }
}
