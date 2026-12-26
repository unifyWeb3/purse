import type { Run } from "@purse/client";
import { deployment } from "../deployment";
import { getLocalRunTxs, type RunTxRecord } from "./txstore";
import { isTxHash } from "./explorer";
import { memoEntryFor } from "./memoList";
import type { ChainRunTxs } from "./runEvents";

export interface RunTxs {
  create?: string;
  /** Deployment/secondary pay transaction; for a refused run this is the refusal tx. */
  pay?: string;
  /** Payment transactions of each round known to this browser, oldest first. */
  pays: string[];
  refusalTxs: string[];
  claims: Record<string, string>;
  reclaims: Record<string, string>;
  /** Entries whose blocked address was replaced before payment. */
  fixes: Record<string, { tx: string; wasListedAs: string | null }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hashMapFrom(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    value.forEach((hash, i) => {
      if (isTxHash(hash)) out[String(i)] = hash;
    });
    return out;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isTxHash(v)) {
      const match = /(\d+)\s*$/.exec(k);
      out[match ? match[1] : k] = v;
    }
  }
  return out;
}

function readDeploymentEntry(runId: string): Record<string, unknown> | null {
  const txs = deployment.txs;
  if (!txs) return null;
  if (Array.isArray(txs)) {
    const hit = txs.find((item) => isRecord(item) && String(item.runId ?? item.run_id ?? item.run) === runId);
    return isRecord(hit) ? hit : null;
  }
  if (isRecord(txs)) {
    const direct = txs[runId] ?? txs[`run:${runId}`] ?? txs[`run-${runId}`];
    if (isRecord(direct)) return direct;
    if (typeof direct === "string" && isTxHash(direct)) return { pay: direct };
    return null;
  }
  return null;
}

/**
 * Merge transaction hashes known from the deployment file (seeded runs) with
 * hashes this browser submitted (localStorage). Local hashes win when both
 * exist. Nothing here can ever contain a claim secret.
 */
export function getRunTxs(runId: bigint | number | string): RunTxs {
  const key = String(runId);
  const local: RunTxRecord = getLocalRunTxs(key);
  const dep = readDeploymentEntry(key);

  const depCreate = dep && isTxHash(dep.create) ? dep.create : dep && isTxHash(dep.createTx) ? dep.createTx : undefined;
  const depPay =
    dep && isTxHash(dep.pay) ? dep.pay : dep && isTxHash(dep.payTx) ? dep.payTx : dep && isTxHash(dep.txHash) ? dep.txHash : undefined;

  const refusalSet: string[] = [];
  const addRefusal = (hash: unknown) => {
    if (isTxHash(hash) && !refusalSet.includes(hash)) refusalSet.push(hash);
  };
  if (dep) {
    addRefusal(dep.refusal);
    addRefusal(dep.refusalTx);
    if (Array.isArray(dep.refusals)) dep.refusals.forEach(addRefusal);
  }
  for (const hash of local.refusalTxs ?? []) addRefusal(hash);

  const depClaims = {
    ...(dep ? hashMapFrom(dep.claims) : {}),
    ...(dep ? hashMapFrom(dep.claim) : {}),
    ...(dep && isRecord(dep) ? collectIndexed(dep, /^claim[:_-]?(\d+)$/i) : {}),
  };
  const depReclaims = {
    ...(dep ? hashMapFrom(dep.reclaims) : {}),
    ...(dep ? hashMapFrom(dep.reclaim) : {}),
    ...(dep && isRecord(dep) ? collectIndexed(dep, /^reclaim[:_-]?(\d+)$/i) : {}),
  };

  // Seeded runs record one hash per payment round as pay, pay2, pay3, ...
  const depPays: string[] = [];
  if (dep) {
    const rounds = Object.keys(dep)
      .map((k) => /^pay(\d*)$/.exec(k))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => ({ n: m[1] === "" ? 1 : Number(m[1]), key: m[0] }))
      .sort((a, b) => a.n - b.n);
    for (const { key } of rounds) {
      const hash = dep[key];
      if (isTxHash(hash)) depPays.push(hash);
    }
  }

  // The recorded run's one fix replaced the sample exchange address of entry 1.
  const depFixes: Record<string, { tx: string; from: string }> = {};
  const exchange = deployment.sampleWinners?.exchangeBlocked;
  if (dep && isTxHash(dep.setDestination) && exchange) depFixes["1"] = { tx: dep.setDestination, from: exchange };

  return {
    create: local.create ?? depCreate,
    pay: local.pay ?? depPay,
    pays: local.pays && local.pays.length > 0 ? local.pays : depPays,
    refusalTxs: refusalSet,
    claims: { ...depClaims, ...(local.claims ?? {}) },
    reclaims: { ...depReclaims, ...(local.reclaims ?? {}) },
    fixes: Object.fromEntries(
      Object.entries({ ...depFixes, ...(local.fixes ?? {}) }).map(([i, f]) => [i, { tx: f.tx, wasListedAs: memoEntryFor(f.from)?.name ?? null }]),
    ),
  };
}

function collectIndexed(obj: Record<string, unknown>, pattern: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const m = pattern.exec(k);
    if (m && isTxHash(v)) out[m[1]] = v;
  }
  return out;
}

/** Refusal tx hashes oldest-to-newest best effort: on-chain history then local. */
export function refusalTxHashes(runId: bigint | number | string, txs: RunTxs, hasReceipt: boolean): string[] {
  const out: string[] = [];
  for (const hash of txs.refusalTxs) {
    if (isTxHash(hash) && !out.includes(hash)) out.push(hash);
  }
  // A deployment `pay` hash for a run with refusals and no receipt is the refusal tx.
  if (!hasReceipt && txs.pay && isTxHash(txs.pay) && !out.includes(txs.pay)) out.push(txs.pay);
  return out;
}

/** Do these transactions account for everything the contract says happened to the run? */
export function isComplete(run: Pick<Run, "receipts" | "refusals" | "entries">, txs: ChainRunTxs): boolean {
  return (
    txs.create !== undefined &&
    txs.pays.length === run.receipts.length &&
    txs.refusalTxs.length === run.refusals.length &&
    run.entries.every((e) => (e.status !== "claimed" || !!txs.claims[e.index]) && (e.status !== "reclaimed" || !!txs.reclaims[e.index]))
  );
}

/** What the network says wins; a saved link only fills a gap. */
export function mergeChainTxs(saved: RunTxs, chain: ChainRunTxs): RunTxs {
  const fixes = { ...saved.fixes };
  for (const [entry, tx] of Object.entries(chain.fixes)) fixes[entry] = { tx, wasListedAs: saved.fixes[entry]?.wasListedAs ?? null };
  return {
    create: chain.create ?? saved.create,
    pay: chain.pays[0] ?? saved.pay,
    pays: chain.pays.length >= saved.pays.length ? chain.pays : saved.pays,
    refusalTxs: chain.refusalTxs.length >= saved.refusalTxs.length ? chain.refusalTxs : saved.refusalTxs,
    claims: { ...saved.claims, ...chain.claims },
    reclaims: { ...saved.reclaims, ...chain.reclaims },
    fixes,
  };
}
