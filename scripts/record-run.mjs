#!/usr/bin/env node
// Print the public evidence for a run, and with --save keep its transaction hashes in
// deployments/testnet.json:  npm run record -- 4 18 [--save]
//
// The hashes are looked up twice, from the contract's recent events and from Horizon's
// full history, and must agree. Prints labels, statuses, amounts and hashes only: claim
// links are never needed and never shown.
import assert from "node:assert/strict";
import { fetchRunTxs } from "../apps/web/src/lib/runEvents.ts";
import { fetchRunHistory } from "../apps/web/src/lib/runHistory.ts";
import { isComplete } from "../apps/web/src/lib/runTxs.ts";
import { explorerTxUrl, loadClientModule, readDeployment, writeDeployment } from "./lib.mjs";

const args = process.argv.slice(2);
const save = args.includes("--save");
const ids = args.filter((a) => /^\d+$/.test(a));
assert.ok(ids.length > 0, "Usage: npm run record -- <run id> [more ids] [--save]");

const app = process.env.PUBLIC_APP_URL ?? "https://purse-lime.vercel.app";
const { PurseClient } = await loadClientModule();
const client = new PurseClient();
const deployment = readDeployment();
const link = (hash) => `[\`${hash.slice(0, 8)}…${hash.slice(-4)}\`](${explorerTxUrl(hash)})`;
const flat = (t) => JSON.stringify([t.create, t.pays, t.refusalTxs, Object.entries(t.claims).sort(), Object.entries(t.reclaims).sort(), Object.entries(t.fixes).sort()]);

for (const id of ids) {
  const run = await client.getRun(BigInt(id));
  assert.ok(run, `Run ${id} does not exist`);
  const history = await fetchRunHistory(run);
  assert.ok(isComplete(run, history), `Horizon is missing transactions of run ${id}; try again in a minute`);
  const recent = await fetchRunTxs(run).catch(() => null);
  const both = recent !== null && isComplete(run, recent);
  if (both) assert.equal(flat(history), flat(recent), `The two sources disagree about run ${id}`);

  console.log(`\n### Run ${id} (Stellar Testnet)\n`);
  console.log(`Receipt: ${app}/r/${id} · organizer \`${run.organizer}\` · hashes from ${both ? "contract events and Horizon, which agree" : "Horizon (events have expired)"}\n`);
  console.log("| Winner | Prize | Status | Transaction |\n| --- | --- | --- | --- |");
  for (const e of run.entries) {
    const round = run.receipts.findIndex((r) => r.payouts.some((p) => p.entryIndex === e.index));
    const hash = history.claims[e.index] ?? history.reclaims[e.index] ?? (round >= 0 ? history.pays[round] : undefined);
    const how = e.destination.kind === "claim" ? `${e.status}${e.claimTo ? ` to \`${e.claimTo.slice(0, 5)}…${e.claimTo.slice(-4)}\`` : ""}` : e.status;
    console.log(`| ${e.label} | $${(Number(e.usdCents) / 100).toFixed(2)} | ${how} | ${hash ? link(hash) : "none yet"} |`);
  }
  const claims = run.entries.filter((e) => e.destination.kind === "claim");
  if (claims.length > 0) console.log(`\nClaims completed: ${claims.filter((e) => e.status === "claimed").length} of ${claims.length}`);

  if (save) {
    const saved = { create: history.create };
    history.pays.forEach((hash, i) => (saved[i === 0 ? "pay" : `pay${i + 1}`] = hash));
    if (history.refusalTxs.length > 0) saved.refusals = history.refusalTxs;
    for (const [i, hash] of Object.entries(history.claims)) saved[`claim${i}`] = hash;
    for (const [i, hash] of Object.entries(history.reclaims)) saved[`reclaim${i}`] = hash;
    if (id === String(deployment.demoRunId) || deployment.txs[id]?.setDestination) saved.setDestination = Object.values(history.fixes)[0];
    deployment.txs[id] = { ...deployment.txs[id], ...saved };
    writeDeployment(deployment);
    console.log(`\nSaved the hashes of run ${id} to deployments/testnet.json.`);
  }
}
