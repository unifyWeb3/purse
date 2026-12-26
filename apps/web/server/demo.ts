/**
 * /api/demo — privileged demo-organizer actions (create / pay / fix / reclaim).
 * The demo organizer secret exists only in the server environment. Every POST
 * is rate limited per client IP before anything else happens. The only secret
 * ever returned is the one-time claim key inside the new run's claim link.
 */
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { PurseClient, type Destination, type Run, type PayOutcome } from "@purse/client";
import { deployment, deployedContractId } from "../src/deployment";
import { claimPubkeyHexForSecret } from "../src/lib/claim";
import { parseMuxedAddress } from "@purse/client/encoding";
import { parseAddressInput } from "../src/lib/address";
import { checkDestination, type CheckResult } from "../src/lib/readiness";
import { clientIp, createRateLimiter, type RateLimiter } from "./rateLimit";

export interface DemoEnv {
  DEMO_ORGANIZER_SECRET?: string;
}

/** Contract operations the handler needs; replaceable in tests. */
export interface DemoOps {
  organizer: string;
  getRun(runId: bigint): Promise<Run | null>;
  createRun(params: {
    name: string;
    entries: Array<Parameters<PurseClient["createRun"]>[0]["entries"][number]>;
  }): Promise<{ runId: bigint; txHash: string }>;
  payRun(runId: bigint, entryIndices: number[]): Promise<{ outcome: PayOutcome; txHash: string }>;
  reclaim(runId: bigint, entryIndex: number): Promise<{ stroops: bigint; txHash: string }>;
  setDestination(runId: bigint, entryIndex: number, destination: Destination): Promise<{ txHash: string }>;
  /** Same readiness check the address-check page uses (memo directory + account exists). */
  check(destination: Destination, entry: { label: string; deadline: number }): Promise<CheckResult>;
  /** Does the demo account hold enough testnet XLM for another run? */
  canFundRun(): Promise<boolean>;
  now(): number;
}

export const DEMO_RUN_NAME = "Stellar Hacks: Full Orbit — demo payout";
export const CLAIM_ENTRY_INDEX = 2;
export const CLAIM_DEADLINE_SEC = 90 * 24 * 3600;
export const DEMO_RATE_LIMIT = { limit: 10, windowMs: 10 * 60 * 1000 };
/** A full demo run costs about 1,050 XLM; below this the demo stops taking new runs. */
export const MIN_DEMO_BALANCE_XLM = 2_500n;
/** Hard per-run cap: pay / fix / reclaim refuse any run worth more than this ($200.00). */
export const DEMO_RUN_CAP_USD_CENTS = 20_000n;
/** The one run `create` ever builds is worth exactly this ($120.00). */
export const DEMO_RUN_TOTAL_USD_CENTS = 12_000n;
/** Per-instance global cap on fresh demo runs: 30 per hour, across all callers. */
export const DEMO_CREATE_CAP = { limit: 30, windowMs: 60 * 60 * 1000 };

let defaultCreateLimiter: RateLimiter | null = null;
function sharedCreateLimiter(): RateLimiter {
  defaultCreateLimiter ??= createRateLimiter(DEMO_CREATE_CAP);
  return defaultCreateLimiter;
}

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });
}

let lastWrite: Promise<unknown> = Promise.resolve();

/**
 * All demo runs share one Stellar account, and the network takes one waiting
 * transaction per account. Run writes one after another so two visitors at once
 * don't reject each other. (Across server instances, the client resends.)
 */
export function inTurn<T>(write: () => Promise<T>): Promise<T> {
  const next = lastWrite.then(write, write);
  lastWrite = next.catch(() => undefined);
  return next;
}

export function createDemoOps(secret: string): DemoOps | null {
  const contractId = deployedContractId();
  if (!contractId) return null;
  let keypair: Keypair;
  try {
    keypair = Keypair.fromSecret(secret);
  } catch {
    return null;
  }
  const organizer = keypair.publicKey();
  const client = new PurseClient({
    contractId,
    rpcUrl: deployment.rpcUrl,
    networkPassphrase: deployment.networkPassphrase,
    horizonUrl: deployment.horizonUrl,
    publicKey: organizer,
    resendRejected: true,
    signTransaction: (xdr, opts) => {
      const tx = TransactionBuilder.fromXDR(xdr, opts.networkPassphrase);
      tx.sign(keypair);
      return { signedTxXdr: tx.toXDR() };
    },
  });
  return {
    organizer,
    getRun: (id) => client.getRun(id),
    createRun: (p) => inTurn(() => client.createRun({ organizer, name: p.name, entries: p.entries })),
    payRun: (runId, entryIndices) => inTurn(() => client.payRun({ organizer, runId, entryIndices })),
    reclaim: (runId, entryIndex) => inTurn(() => client.reclaim({ organizer, runId, entryIndex })),
    setDestination: (runId, entryIndex, destination) =>
      inTurn(() => client.setDestination({ organizer, runId, entryIndex, destination })),
    canFundRun: async () => {
      const res = await fetch(`${deployment.horizonUrl}/accounts/${organizer}`);
      if (!res.ok) return true; // Unknown: let the payment itself decide.
      const account = (await res.json()) as { balances?: Array<{ asset_type: string; balance: string }> };
      const xlm = account.balances?.find((b) => b.asset_type === "native")?.balance ?? "0";
      return BigInt(xlm.split(".")[0]) >= MIN_DEMO_BALANCE_XLM;
    },
    check: async (destination, entry) => {
      const run = () =>
        checkDestination({ destination, label: entry.label, deadline: entry.deadline }, { horizonUrl: deployment.horizonUrl });
      const first = await run();
      if (first.status !== "error") return first;
      console.warn("[demo] address check failed, retrying once");
      return run();
    },
    now: () => Math.floor(Date.now() / 1000),
  };
}

function parseRunId(value: unknown): bigint | null {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string" || !/^\d{1,20}$/.test(text)) return null;
  const id = BigInt(text);
  return id <= 0xffff_ffff_ffff_ffffn ? id : null;
}

function parseIndices(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 200) return null;
  const out: number[] = [];
  for (const v of value) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 0xffff_ffff) return null;
    if (out.includes(v)) return null;
    out.push(v);
  }
  return out;
}

async function createAction(ops: DemoOps): Promise<Response> {
  const w = deployment.sampleWinners;
  if (!w) return json(503, { error: "demo_unavailable" });
  let muxed: { base: string; id: bigint };
  try {
    muxed = parseMuxedAddress(w.muxed);
  } catch {
    return json(503, { error: "demo_unavailable" });
  }
  const claimKey = Keypair.random();
  const secret = claimKey.secret();
  const deadline = ops.now() + CLAIM_DEADLINE_SEC;
  const entries = [
      { label: "Ada O.", usdCents: 5000n, destination: { kind: "wallet" as const, address: w.walletA } },
      { label: "Chidi E.", usdCents: 2000n, destination: { kind: "wallet" as const, address: w.exchangeBlocked } },
      {
        label: "Lagos student",
        usdCents: 3000n,
        destination: { kind: "claim" as const, pubkeyHex: claimPubkeyHexForSecret(secret) },
        deadline,
      },
      { label: "Tomi A.", usdCents: 2000n, destination: { kind: "muxed" as const, address: muxed.base, id: muxed.id } },
  ];
  // Nothing from the request body reaches here: the run is always this fixed $120.00 run.
  if (entries.reduce((sum, e) => sum + e.usdCents, 0n) !== DEMO_RUN_TOTAL_USD_CENTS) {
    return json(500, { error: "demo_unavailable" });
  }
  const { runId, txHash } = await ops.createRun({ name: DEMO_RUN_NAME, entries });
  return json(200, {
    runId: runId.toString(),
    claimIndex: CLAIM_ENTRY_INDEX,
    organizer: ops.organizer,
    claimLink: `/c/${runId.toString()}/${CLAIM_ENTRY_INDEX}#${secret}`,
    createTxHash: txHash,
  });
}

async function loadDemoRun(ops: DemoOps, runId: bigint): Promise<{ run: Run } | { response: Response }> {
  const run = await ops.getRun(runId);
  if (!run) return { response: json(404, { error: "run_not_found" }) };
  if (run.organizer !== ops.organizer) return { response: json(403, { error: "not_demo_run" }) };
  if (run.totalUsdCents > DEMO_RUN_CAP_USD_CENTS) return { response: json(403, { error: "run_over_cap" }) };
  return { run };
}

async function payAction(ops: DemoOps, body: Record<string, unknown>): Promise<Response> {
  const runId = parseRunId(body.runId);
  const indices = parseIndices(body.entryIndices);
  if (runId === null || indices === null) return json(400, { error: "bad_request" });
  const loaded = await loadDemoRun(ops, runId);
  if ("response" in loaded) return loaded.response;
  const { run } = loaded;
  // A run can be paid in several rounds: what matters is each selected entry still being pending.
  for (const i of indices) {
    const entry = run.entries[i];
    if (!entry || entry.status !== "pending") return json(409, { error: "entry_not_pending" });
    if (entry.destination.kind === "claim" && entry.deadline <= ops.now()) {
      return json(409, { error: "entry_expired" });
    }
  }
  // The browser runs the same check first; repeat it here so a direct call cannot
  // pay an exchange address. The contract itself does not know the memo list.
  const checks = await Promise.all(
    indices.map((i) => {
      const entry = run.entries[i];
      return ops.check(entry.destination, { label: entry.label, deadline: entry.deadline });
    }),
  );
  if (checks.some((c) => c.status === "error")) return json(502, { error: "upstream_error" });
  if (checks.some((c) => c.status !== "ready")) return json(422, { error: "address_not_ready" });

  const { outcome, txHash } = await ops.payRun(runId, indices);
  return json(200, { txHash, outcome: outcome.status });
}

const MAX_ADDRESS_LENGTH = 128;

async function fixAction(ops: DemoOps, body: Record<string, unknown>): Promise<Response> {
  const runId = parseRunId(body.runId);
  const idx = body.entryIndex;
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (
    runId === null ||
    typeof idx !== "number" ||
    !Number.isInteger(idx) ||
    idx < 0 ||
    idx > 0xffff_ffff ||
    address === "" ||
    address.length > MAX_ADDRESS_LENGTH
  ) {
    return json(400, { error: "bad_request" });
  }
  // Only a wallet (G…) or muxed (M…) address: a fix never swaps in a claim link.
  const parsed = parseAddressInput(address);
  if (!parsed.ok) return json(400, { error: "bad_address" });

  const loaded = await loadDemoRun(ops, runId);
  if ("response" in loaded) return loaded.response;
  const entry = loaded.run.entries[idx];
  if (!entry || entry.status !== "pending") return json(409, { error: "entry_not_pending" });

  // Anyone can call this endpoint, so it may only repair an entry that is actually
  // blocked today; a winner whose address already works cannot be redirected.
  const current = await ops.check(entry.destination, { label: entry.label, deadline: entry.deadline });
  if (current.status === "error") return json(502, { error: "upstream_error" });
  if (current.status !== "blocked") return json(409, { error: "entry_not_blocked" });

  // The replacement must pass the same readiness check the organizer sees.
  const next = await ops.check(parsed.destination, { label: entry.label, deadline: 0 });
  if (next.status === "error") return json(502, { error: "upstream_error" });
  if (next.status !== "ready") return json(422, { error: "address_not_ready" });

  const { txHash } = await ops.setDestination(runId, idx, parsed.destination);
  return json(200, { txHash });
}

function isRecordedRun(runId: bigint): boolean {
  return [deployment.demoRunId, deployment.refusalRunId].some((id) => id != null && BigInt(id) === runId);
}

async function reclaimAction(ops: DemoOps, body: Record<string, unknown>): Promise<Response> {
  const runId = parseRunId(body.runId);
  const idx = body.entryIndex;
  if (runId === null || typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx > 0xffff_ffff) {
    return json(400, { error: "bad_request" });
  }
  const loaded = await loadDemoRun(ops, runId);
  if ("response" in loaded) return loaded.response;
  const entry = loaded.run.entries[idx];
  if (!entry || entry.destination.kind !== "claim" || entry.status !== "held") {
    return json(409, { error: "entry_not_pending" });
  }
  // The recorded runs are public evidence; nobody may change them through the demo API.
  if (isRecordedRun(runId)) return json(403, { error: "recorded_run" });
  if (ops.now() <= entry.deadline) return json(409, { error: "claim_not_expired" });
  const { stroops, txHash } = await ops.reclaim(runId, idx);
  return json(200, { txHash, stroops: stroops.toString() });
}

export interface DemoDeps {
  env: DemoEnv;
  limiter: RateLimiter;
  /** Global (all callers) limiter for fresh demo runs; defaults to 30 per hour per instance. */
  createLimiter?: RateLimiter;
  socketAddress?: string | null;
  /** Test seam: replaces the real contract-backed operations. */
  ops?: DemoOps | null;
}

/** Error text for server logs: short, single-line, secret seeds removed. */
export function describeError(e: unknown): string {
  const text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return text.replace(/S[A-Z2-7]{55}/g, "[redacted]").replace(/\s+/g, " ").slice(0, 600);
}

export async function handleDemo(request: Request, deps: DemoDeps): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST" });

  // Rate limit first: counts every POST, including ones that will be rejected below.
  const verdict = deps.limiter.check(clientIp(request.headers, deps.socketAddress));
  if (!verdict.ok) {
    return json(429, { error: "rate_limited", retryAfterSec: verdict.retryAfterSec }, {
      "retry-after": String(verdict.retryAfterSec),
    });
  }

  const secret = (deps.env.DEMO_ORGANIZER_SECRET ?? "").trim();
  if (!deps.ops && !secret) return json(503, { error: "demo_unavailable" });

  let body: Record<string, unknown> = {};
  const raw = await request.text();
  if (raw.trim() !== "") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(400, { error: "bad_request" });
      body = parsed as Record<string, unknown>;
    } catch {
      return json(400, { error: "invalid_json" });
    }
  }
  const action = body.action === undefined ? "create" : body.action;
  if (action !== "create" && action !== "pay" && action !== "fix" && action !== "reclaim") return json(400, { error: "bad_request" });

  if (!deps.ops && !deployedContractId()) return json(503, { error: "not_deployed" });
  const ops = deps.ops ?? createDemoOps(secret);
  if (!ops) return json(503, { error: "demo_unavailable" });

  try {
    if (action === "create") {
      const slot = (deps.createLimiter ?? sharedCreateLimiter()).check("global-create");
      if (!slot.ok) return json(429, { error: "demo_busy" }, { "retry-after": String(slot.retryAfterSec) });
      if (!(await ops.canFundRun())) return json(503, { error: "demo_low_funds" });
      return await createAction(ops);
    }
    if (action === "pay") return await payAction(ops, body);
    if (action === "fix") return await fixAction(ops, body);
    return await reclaimAction(ops, body);
  } catch (e) {
    // The response stays generic; the server log gets the error with any key redacted.
    const requestId = request.headers.get("x-vercel-id") ?? "local";
    console.error(`[demo] ${new Date().toISOString()} ${action} failed (request ${requestId}): ${describeError(e)}`);
    return json(502, { error: "upstream_error" });
  }
}
