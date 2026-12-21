/**
 * /api/demo — privileged demo-organizer actions (create / pay / reclaim).
 * The demo organizer secret exists only in the server environment. Every POST
 * is rate limited per client IP before anything else happens. The only secret
 * ever returned is the one-time claim key inside the new run's claim link.
 */
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { PurseClient, type Run, type PayOutcome } from "@purse/client";
import { deployment, deployedContractId } from "../src/deployment";
import { claimPubkeyHexForSecret } from "../src/lib/claim";
import { parseMuxedAddress } from "@purse/client/encoding";
import { clientIp, type RateLimiter } from "./rateLimit";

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
  now(): number;
}

export const DEMO_RUN_NAME = "Stellar Hacks: Full Orbit — demo payout";
export const CLAIM_ENTRY_INDEX = 2;
export const CLAIM_DEADLINE_SEC = 7 * 24 * 3600;
export const DEMO_RATE_LIMIT = { limit: 10, windowMs: 10 * 60 * 1000 };

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });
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
    signTransaction: (xdr, opts) => {
      const tx = TransactionBuilder.fromXDR(xdr, opts.networkPassphrase);
      tx.sign(keypair);
      return { signedTxXdr: tx.toXDR() };
    },
  });
  return {
    organizer,
    getRun: (id) => client.getRun(id),
    createRun: (p) => client.createRun({ organizer, name: p.name, entries: p.entries }),
    payRun: (runId, entryIndices) => client.payRun({ organizer, runId, entryIndices }),
    reclaim: (runId, entryIndex) => client.reclaim({ organizer, runId, entryIndex }),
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
  const { runId, txHash } = await ops.createRun({
    name: DEMO_RUN_NAME,
    entries: [
      { label: "Ada O.", usdCents: 5000n, destination: { kind: "wallet", address: w.walletA } },
      { label: "Chidi E.", usdCents: 2000n, destination: { kind: "wallet", address: w.exchangeBlocked } },
      {
        label: "Lagos student",
        usdCents: 3000n,
        destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) },
        deadline,
      },
      { label: "Tomi A.", usdCents: 2000n, destination: { kind: "muxed", address: muxed.base, id: muxed.id } },
    ],
  });
  return json(200, {
    runId: runId.toString(),
    claimIndex: CLAIM_ENTRY_INDEX,
    claimLink: `/c/${runId.toString()}/${CLAIM_ENTRY_INDEX}#${secret}`,
    createTxHash: txHash,
  });
}

async function loadDemoRun(ops: DemoOps, runId: bigint): Promise<{ run: Run } | { response: Response }> {
  const run = await ops.getRun(runId);
  if (!run) return { response: json(404, { error: "run_not_found" }) };
  if (run.organizer !== ops.organizer) return { response: json(403, { error: "not_demo_run" }) };
  return { run };
}

async function payAction(ops: DemoOps, body: Record<string, unknown>): Promise<Response> {
  const runId = parseRunId(body.runId);
  const indices = parseIndices(body.entryIndices);
  if (runId === null || indices === null) return json(400, { error: "bad_request" });
  const loaded = await loadDemoRun(ops, runId);
  if ("response" in loaded) return loaded.response;
  const { run } = loaded;
  if (run.status !== "created") return json(409, { error: "run_already_paid" });
  for (const i of indices) {
    const entry = run.entries[i];
    if (!entry || entry.status !== "pending") return json(409, { error: "entry_not_pending" });
    if (entry.destination.kind === "claim" && entry.deadline <= ops.now()) {
      return json(409, { error: "entry_expired" });
    }
  }
  const { outcome, txHash } = await ops.payRun(runId, indices);
  return json(200, { txHash, outcome: outcome.status });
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
  if (ops.now() <= entry.deadline) return json(409, { error: "claim_not_expired" });
  const { stroops, txHash } = await ops.reclaim(runId, idx);
  return json(200, { txHash, stroops: stroops.toString() });
}

export interface DemoDeps {
  env: DemoEnv;
  limiter: RateLimiter;
  socketAddress?: string | null;
  /** Test seam: replaces the real contract-backed operations. */
  ops?: DemoOps | null;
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
  if (action !== "create" && action !== "pay" && action !== "reclaim") return json(400, { error: "bad_request" });

  if (!deps.ops && !deployedContractId()) return json(503, { error: "not_deployed" });
  const ops = deps.ops ?? createDemoOps(secret);
  if (!ops) return json(503, { error: "demo_unavailable" });
  if (deployment.demoOrganizer && ops.organizer !== deployment.demoOrganizer) {
    return json(503, { error: "demo_unavailable" });
  }

  try {
    if (action === "create") return await createAction(ops);
    if (action === "pay") return await payAction(ops, body);
    return await reclaimAction(ops, body);
  } catch {
    // Deliberately generic: never echo SDK errors (they can contain request internals).
    return json(502, { error: "upstream_error" });
  }
}
