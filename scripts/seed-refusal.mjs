#!/usr/bin/env node
// Real refusal drill on the PRIMARY deployed contract:
//   1. admin sets limits to (reflector 900s, redstone 1s, divergence 200 bps)
//   2. admin creates a one-entry run and calls pay_run([0]) -> Refused(redstone_stale)
//   3. ALWAYS restores limits to (900, 21600, 200) in a finally block
// Uses the `purse-admin` Stellar CLI identity for signing (secret read from
// `stellar keys secret purse-admin` in-process and never printed/committed).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  DEFAULT_LIMITS,
  explorerAccountUrl,
  explorerContractUrl,
  explorerTxUrl,
  horizonNativeBalance,
  keypairSigner,
  loadClientModule,
  readDeployment,
  toJson,
  writeDeployment,
} from "./lib.mjs";

const RUN_NAME = "Refusal drill — RedStone stale guard";

function readAdminSecret() {
  if (process.env.ADMIN_SECRET) return process.env.ADMIN_SECRET.trim();
  const res = spawnSync("stellar", ["keys", "secret", "purse-admin"], {
    encoding: "utf8",
    timeout: 30_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (res.error) throw new Error(`Could not run stellar CLI to read purse-admin key: ${res.error.message}`);
  if (res.status !== 0) throw new Error("Could not read the purse-admin key from the Stellar CLI identity store (stellar keys secret purse-admin failed)");
  return res.stdout.trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const deployment = readDeployment();
  if (!deployment.contractId) throw new Error("deployments/testnet.json has no contractId; run `npm run deploy` first");
  assert.ok(deployment.sampleWinners?.walletA, "deployments.testnet.json sampleWinners.walletA missing");

  const adminKey = Keypair.fromSecret(readAdminSecret());
  const admin = adminKey.publicKey();
  assert.equal(admin, deployment.admin, "purse-admin identity does not match deployments.testnet.json admin");

  const { PurseClient } = await loadClientModule();
  const client = new PurseClient({
    publicKey: admin,
    signTransaction: keypairSigner(adminKey, TransactionBuilder, deployment.networkPassphrase),
  });

  const walletA = deployment.sampleWinners.walletA;
  const walletABefore = await horizonNativeBalance(walletA);
  const organizerBefore = await horizonNativeBalance(admin);

  let runId = null;
  let armTxHash = null;
  let createTxHash = null;
  let payTxHash = null;
  let outcome = null;
  let primaryError = null;
  let restoreTxHash = null;
  let restoreError = null;
  let walletAAfter = null;
  let organizerAfter;
  let finalConfig = null;

  try {
    // If a prior interrupted drill left non-default limits, restore them first.
    const cfg0 = await client.getConfig();
    if (
      cfg0.reflectorMaxAge !== DEFAULT_LIMITS.reflectorMaxAgeSec ||
      cfg0.redstoneMaxAge !== DEFAULT_LIMITS.redstoneMaxAgeSec ||
      cfg0.maxDivergenceBps !== DEFAULT_LIMITS.maxDivergenceBps
    ) {
      console.warn(
        `Pre-existing limits were non-default (${cfg0.reflectorMaxAge}/${cfg0.redstoneMaxAge}/${cfg0.maxDivergenceBps}); restoring defaults before the drill`,
      );
      await client.setLimits({ admin, ...limitParams(DEFAULT_LIMITS) });
    }

    const arm = await client.setLimits({ admin, reflectorMaxAge: 900, redstoneMaxAge: 1, maxDivergenceBps: 200 });
    armTxHash = arm.txHash;
    const cfgArmed = await client.getConfig();
    assert.equal(cfgArmed.reflectorMaxAge, 900);
    assert.equal(cfgArmed.redstoneMaxAge, 1);
    assert.equal(cfgArmed.maxDivergenceBps, 200);
    console.log(`Armed stale-guard limit: 900/1/200 (set_limits tx ${armTxHash})`);

    const created = await client.createRun({
      organizer: admin,
      name: RUN_NAME,
      entries: [{ label: "Ada O.", usdCents: 100n, destination: { kind: "wallet", address: walletA } }],
    });
    runId = created.runId;
    createTxHash = created.txHash;
    console.log(`Created refusal run #${runId} (create tx ${createTxHash})`);

    const paid = await client.payRun({ organizer: admin, runId, entryIndices: [0] });
    payTxHash = paid.txHash;
    outcome = paid.outcome;
    console.log(`pay_run tx ${payTxHash} -> ${outcome.status}${outcome.status === "refused" ? ` (${outcome.refusal.reason})` : ""}`);

    if (outcome.status !== "refused") {
      throw new Error(`Expected pay_run to be Refused, got ${outcome.status}; aborting and restoring limits`);
    }
    if (outcome.refusal.reason !== "redstone_stale") {
      throw new Error(
        `Expected refusal reason redstone_stale, got ${outcome.refusal.reason}. ` +
          `(redstone_unavailable means the live RedStone feed is currently unavailable; restore ran, retry this script later.)`,
      );
    }
    const refusal = outcome.refusal;
    assert.equal(refusal.redstoneMaxAge, 1);
    assert.equal(refusal.reflectorMaxAge, 900);
    assert.equal(refusal.maxDivergenceBps, 200);

    const run = await client.getRun(runId);
    assert.ok(run, "refusal run not found after pay_run");
    assert.equal(run.status, "created");
    assert.equal(run.receipt, null);
    assert.deepEqual(run.receipts, []);
    assert.ok(run.refusals.length >= 1, "no refusal persisted");
    assert.equal(run.refusals[run.refusals.length - 1].reason, "redstone_stale");
    assert.equal(run.entries[0].status, "pending");
    assert.equal(run.entries[0].stroops, 0n);

    walletAAfter = await horizonNativeBalance(walletA);
    assert.equal(walletAAfter, walletABefore, `walletA balance changed during refusal (${walletABefore} -> ${walletAAfter})`);
  } catch (err) {
    primaryError = err;
  } finally {
    // ALWAYS restore the default limits, even if the drill failed.
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const restored = await client.setLimits({ admin, ...limitParams(DEFAULT_LIMITS) });
        restoreTxHash = restored.txHash;
        break;
      } catch (err) {
        restoreError = err;
        if (attempt < 3) await sleep(1500 * attempt);
      }
    }
    try {
      finalConfig = await client.getConfig();
    } catch (err) {
      if (!restoreError) restoreError = err;
    }
    organizerAfter = await horizonNativeBalance(admin).catch(() => null);
  }

  if (restoreError || !restoreTxHash) {
    throw new Error(
      `CRITICAL: failed to restore limits to 900/21600/200 after refusal drill: ${restoreError?.message ?? "no restore tx"}. ` +
        `Run scripts/seed-refusal.mjs again or restore manually.` +
        (primaryError ? ` (Original error: ${primaryError.message})` : ""),
    );
  }
  assert.ok(finalConfig, "could not read final config");
  assert.equal(finalConfig.reflectorMaxAge, DEFAULT_LIMITS.reflectorMaxAgeSec, "final reflectorMaxAge not restored");
  assert.equal(finalConfig.redstoneMaxAge, DEFAULT_LIMITS.redstoneMaxAgeSec, "final redstoneMaxAge not restored");
  assert.equal(finalConfig.maxDivergenceBps, DEFAULT_LIMITS.maxDivergenceBps, "final maxDivergenceBps not restored");
  console.log(`Restored default limits 900/21600/200 (set_limits tx ${restoreTxHash})`);
  if (primaryError) throw primaryError;

  walletAAfter = walletAAfter ?? (await horizonNativeBalance(walletA));
  assert.equal(walletAAfter, walletABefore, "walletA balance changed during refusal");

  const refusal = outcome.refusal;
  const refusalRun = {
    runId: Number(runId),
    name: RUN_NAME,
    organizer: admin,
    reason: refusal.reason,
    redstoneMaxAgeSec: refusal.redstoneMaxAge,
    reflectorMaxAgeSec: refusal.reflectorMaxAge,
    maxDivergenceBps: refusal.maxDivergenceBps,
    armTxHash,
    payTxHash,
    restoreTxHash,
    refusal: {
      reflectorPrice: refusal.reflectorPrice.toString(),
      redstonePrice: refusal.redstonePrice.toString(),
      reflectorTs: refusal.reflectorTs,
      redstoneTs: refusal.redstoneTs,
      divergenceBps: refusal.divergenceBps,
      observedAt: refusal.observedAt,
    },
    recordedAt: new Date().toISOString(),
  };

  deployment.refusalRunId = Number(runId);
  deployment.refusalRun = refusalRun;
  deployment.txs = deployment.txs ?? {};
  deployment.txs[String(runId)] = { arm: armTxHash, create: createTxHash, pay: payTxHash, restore: restoreTxHash };
  writeDeployment(deployment);

  const summary = {
    runId: runId.toString(),
    name: RUN_NAME,
    organizer: admin,
    outcome: outcome.status,
    refusal: {
      reason: refusal.reason,
      reflectorPrice: refusal.reflectorPrice.toString(),
      redstonePrice: refusal.redstonePrice.toString(),
      reflectorTs: refusal.reflectorTs,
      redstoneTs: refusal.redstoneTs,
      reflectorMaxAge: refusal.reflectorMaxAge,
      redstoneMaxAge: refusal.redstoneMaxAge,
      maxDivergenceBps: refusal.maxDivergenceBps,
      divergenceBps: refusal.divergenceBps,
      observedAt: refusal.observedAt,
    },
    txs: { arm: armTxHash, create: createTxHash, pay: payTxHash, restore: restoreTxHash },
    balances: {
      walletA: { before: walletABefore, after: walletAAfter, unchanged: walletAAfter === walletABefore },
      organizer: { before: organizerBefore, after: organizerAfter, note: "organizer paid transaction fees only; no payout" },
    },
    configAfter: {
      reflectorMaxAge: finalConfig.reflectorMaxAge,
      redstoneMaxAge: finalConfig.redstoneMaxAge,
      maxDivergenceBps: finalConfig.maxDivergenceBps,
    },
    explorer: {
      contract: explorerContractUrl(client.contractId),
      armTx: explorerTxUrl(armTxHash),
      createTx: explorerTxUrl(createTxHash),
      payTx: explorerTxUrl(payTxHash),
      restoreTx: explorerTxUrl(restoreTxHash),
      walletA: explorerAccountUrl(walletA),
    },
    updatedDeployment: "refusalRunId, refusalRun, txs",
  };
  console.log(`Refusal drill complete: run #${runId} refused (${refusal.reason}), limits restored 900/21600/200`);
  console.log(toJson(summary));
}

function limitParams(limits) {
  return {
    reflectorMaxAge: limits.reflectorMaxAgeSec,
    redstoneMaxAge: limits.redstoneMaxAgeSec,
    maxDivergenceBps: limits.maxDivergenceBps,
  };
}

main().catch((err) => {
  console.error(err?.stack || (typeof err === "object" ? JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : String(err)));
  process.exit(1);
});
