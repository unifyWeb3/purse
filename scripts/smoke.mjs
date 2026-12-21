#!/usr/bin/env node
// Read-only smoke check against the live testnet deployment. Requires no env
// or secrets. Exits 0 only when every assertion passes.
import assert from "node:assert/strict";
import {
  DEFAULT_LIMITS,
  REDSTONE,
  REFLECTOR,
  XLM_SAC,
  loadClientModule,
  rpcGetTransaction,
  readDeployment,
} from "./lib.mjs";

const deployment = readDeployment();
const failures = [];
let passes = 0;

function pass(label, detail = "") {
  passes++;
  console.log(`PASS ${label}${detail ? ` — ${detail}` : ""}`);
}
function fail(label, err) {
  failures.push(label);
  console.log(`FAIL ${label}: ${err?.message ?? String(err)}`);
}
async function verify(label, fn) {
  try {
    const detail = await fn();
    pass(label, detail ?? "");
  } catch (err) {
    fail(label, err);
  }
}
const hex64 = /^[0-9a-f]{64}$/;
const usd = (cents) => `$${(Number(cents) / 100).toFixed(2)}`;
const short = (h) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : String(h));

async function verifyTxSuccess(label, hash) {
  await verify(label, async () => {
    assert.match(hash, hex64, `invalid tx hash ${hash}`);
    const tx = await rpcGetTransaction(hash);
    assert.ok(tx, `RPC returned no transaction for ${hash}`);
    assert.equal(tx.status, "SUCCESS", `tx ${hash} status=${tx.status}`);
    return `tx ${hash} SUCCESS`;
  });
}

async function main() {
  console.log(`Purse smoke — contract ${deployment.contractId ?? "(missing)"} on ${deployment.network} @ ${deployment.rpcUrl}`);
  assert.ok(deployment.contractId, "deployments/testnet.json has no contractId; deploy first");

  const { PurseClient } = await loadClientModule();
  const client = new PurseClient();
  assert.equal(client.contractId, deployment.contractId);

  // ---- Config -------------------------------------------------------------
  let config = null;
  try {
    config = await client.getConfig();
    await verify("config matches deployment and defaults", async () => {
      assert.equal(config.admin, deployment.admin, "admin != deployment.admin");
      assert.equal(config.reflector, deployment.reflector, "reflector != deployment.reflector");
      assert.equal(config.reflector, REFLECTOR, "reflector != Reflector External constant");
      assert.equal(config.redstone, deployment.redstone, "redstone != deployment.redstone");
      assert.equal(config.redstone, REDSTONE, "redstone != RedStone adapter constant");
      assert.equal(config.xlmSac, deployment.xlmSac, "xlmSac != deployment.xlmSac");
      assert.equal(config.xlmSac, XLM_SAC, "xlmSac != native XLM SAC constant");
      assert.equal(config.reflectorMaxAge, 900, "reflectorMaxAge != 900");
      assert.equal(config.redstoneMaxAge, 21600, "redstoneMaxAge != 21600");
      assert.equal(config.maxDivergenceBps, 200, "maxDivergenceBps != 200");
      assert.equal(deployment.limits.reflectorMaxAgeSec, DEFAULT_LIMITS.reflectorMaxAgeSec);
      assert.equal(deployment.limits.redstoneMaxAgeSec, DEFAULT_LIMITS.redstoneMaxAgeSec);
      assert.equal(deployment.limits.maxDivergenceBps, DEFAULT_LIMITS.maxDivergenceBps);
      return `admin ${config.admin.slice(0, 6)}… limits ${config.reflectorMaxAge}/${config.redstoneMaxAge}/${config.maxDivergenceBps} bps nextRunId=${config.nextRunId}`;
    });
  } catch (err) {
    fail("config matches deployment and defaults", err);
  }

  // ---- Live rate ----------------------------------------------------------
  let rate = null;
  try {
    rate = await client.getRate();
  } catch (err) {
    fail("live getRate responds", err);
  }
  if (rate) {
    await verify("live getRate is fresh", async () => {
      if (rate.status !== "fresh") {
        throw new Error(`live getRate refused (${rate.refusal.reason}); smoke expects fresh feeds right now`);
      }
      return "status fresh";
    });
    if (rate.status === "fresh") {
      await verify("live rate proof median and divergence math", async () => {
        const p = rate.proof;
        const expectedMedian = (p.reflectorPrice + p.redstonePrice) / 2n;
        const diff = p.reflectorPrice >= p.redstonePrice ? p.reflectorPrice - p.redstonePrice : p.redstonePrice - p.reflectorPrice;
        const expectedDiv = expectedMedian > 0n ? Number((diff * 10000n) / expectedMedian) : 0;
        assert.equal(p.medianPrice, expectedMedian, "median != (p1+p2)/2");
        assert.equal(p.divergenceBps, expectedDiv, "divergenceBps mismatch");
        assert.ok(p.reflectorPrice > 0n && p.redstonePrice > 0n, "non-positive oracle price");
        assert.ok(p.observedAt - p.reflectorTs <= p.reflectorMaxAge, "reflector older than limit");
        assert.ok(p.observedAt - p.redstoneTs <= p.redstoneMaxAge, "redstone older than limit");
        return `median ${p.medianPrice} (14dp), reflector ${p.reflectorPrice} ts ${p.reflectorTs}, redstone ${p.redstonePrice} ts ${p.redstoneTs}, divergence ${p.divergenceBps} bps, observedAt ${p.observedAt}`;
      });
    }
  }

  // ---- Demo run -----------------------------------------------------------
  await verify("demoRunId is recorded and paid with a receipt", async () => {
    assert.ok(deployment.demoRunId !== null && deployment.demoRunId !== undefined, "demoRunId is null");
    assert.ok(Number.isInteger(deployment.demoRunId), "demoRunId must be a number");
    const run = await client.getRun(BigInt(deployment.demoRunId));
    assert.ok(run, `run ${deployment.demoRunId} does not exist`);
    assert.equal(run.status, "paid", `run status ${run.status}`);
    assert.ok(run.receipt, "paid run has receipt: null");
    assert.equal(run.organizer, deployment.demoOrganizer, "organizer != deployment.demoOrganizer");
    assert.equal(run.entries.length, 4, `expected 4 entries, got ${run.entries.length}`);
    assert.equal(run.totalUsdCents, 12000n, "totalUsdCents != $120.00");
    assert.equal(run.receipt.paidUsdCents, 10000n, "paidUsdCents != $100.00");
    return `run #${run.id} "${run.name}" organizer ${run.organizer.slice(0, 6)}… total ${usd(run.totalUsdCents)} paid ${usd(run.receipt.paidUsdCents)}`;
  });

  let demoRun = null;
  try {
    demoRun = await client.getRun(BigInt(deployment.demoRunId));
  } catch {
    /* earlier check reports */
  }
  if (demoRun && demoRun.receipt) {
    const receipt = demoRun.receipt;
    await verify("demo receipt sums and per-payout stroops formula", async () => {
      const sumUsd = receipt.payouts.reduce((a, p) => a + p.usdCents, 0n);
      const sumStroops = receipt.payouts.reduce((a, p) => a + p.stroops, 0n);
      assert.equal(receipt.paidUsdCents, sumUsd, "paidUsdCents != sum payouts.usdCents");
      assert.equal(receipt.paidStroops, sumStroops, "paidStroops != sum payouts.stroops");
      assert.ok(receipt.rate.medianPrice > 0n, "median price not positive");
      const expectedMedian = (receipt.rate.reflectorPrice + receipt.rate.redstonePrice) / 2n;
      const diff = receipt.rate.reflectorPrice >= receipt.rate.redstonePrice
        ? receipt.rate.reflectorPrice - receipt.rate.redstonePrice
        : receipt.rate.redstonePrice - receipt.rate.reflectorPrice;
      const expectedDiv = expectedMedian > 0n ? Number((diff * 10000n) / expectedMedian) : 0;
      assert.equal(receipt.rate.medianPrice, expectedMedian, "receipt median mismatch");
      assert.equal(receipt.rate.divergenceBps, expectedDiv, "receipt divergence mismatch");
      assert.equal(receipt.payouts.length, 3, `expected 3 payouts, got ${receipt.payouts.length}`);
      assert.deepEqual(receipt.payouts.map((p) => p.entryIndex), [0, 2, 3], "payout entry indices != [0,2,3]");
      for (const p of receipt.payouts) {
        const expected = (p.usdCents * 10n ** 19n) / receipt.rate.medianPrice;
        assert.equal(p.stroops, expected, `payout ${p.entryIndex} stroops != floor(usdCents*1e19/median)`);
        assert.ok(p.stroops > 0n, `payout ${p.entryIndex} stroops not positive`);
        const entry = demoRun.entries[p.entryIndex];
        assert.equal(entry.status, p.status, `entry ${p.entryIndex} status ${entry.status} != payout ${p.status}`);
        assert.equal(entry.stroops, p.stroops, `entry ${p.entryIndex} stroops != payout stroops`);
      }
      const paidPayouts = receipt.payouts.filter((p) => p.status === "paid");
      const heldPayouts = receipt.payouts.filter((p) => p.status === "held");
      assert.equal(paidPayouts.length, 2, "expected 2 paid payouts (wallet + muxed)");
      assert.equal(heldPayouts.length, 1, "expected 1 held payout (claim)");
      assert.equal(heldPayouts[0].entryIndex, 2, "held payout should be claim entry 2");
      return `paidUsdCents ${usd(receipt.paidUsdCents)}, paidStroops ${receipt.paidStroops}, median ${receipt.rate.medianPrice}, divergence ${receipt.rate.divergenceBps} bps, payouts ${receipt.payouts.map((p) => `#${p.entryIndex}:${p.status}:${p.stroops}`).join(" ")}`;
    });

    await verify("demo entries match sampleWinners (wallet, blocked, claim, muxed)", async () => {
      const w = deployment.sampleWinners;
      assert.ok(w, "sampleWinners missing");
      const [e0, e1, e2, e3] = demoRun.entries;
      assert.equal(e0.destination.kind, "wallet");
      assert.equal(e0.destination.address, w.walletA);
      assert.equal(e0.status, "paid");
      assert.equal(e0.usdCents, 5000n);
      assert.equal(e1.destination.kind, "wallet");
      assert.equal(e1.destination.address, w.exchangeBlocked);
      assert.equal(e1.status, "pending");
      assert.equal(e1.stroops, 0n);
      assert.equal(e2.destination.kind, "claim");
      assert.equal(e2.destination.pubkeyHex.length, 64);
      assert.equal(e2.status, "held");
      assert.ok(e2.deadline > 0, "claim deadline must be > 0");
      assert.ok(e2.stroops > 0n, "held claim entry must reserve stroops > 0");
      assert.equal(e3.destination.kind, "muxed");
      assert.equal(e3.destination.address, w.walletB);
      assert.equal(e3.destination.id, 1n);
      assert.equal(e3.status, "paid");
      const claimPayout = demoRun.receipt.payouts.find((p) => p.entryIndex === 2);
      assert.ok(claimPayout, "no payout proof for claim entry 2");
      assert.equal(claimPayout.status, "held");
      return `#0 wallet ${w.walletA.slice(0, 6)}… paid, #1 exchange ${w.exchangeBlocked.slice(0, 6)}… pending (unselected), #2 claim held until ${e2.deadline}, #3 muxed M…${w.muxed.slice(-6)} (base ${w.walletB.slice(0, 6)}… id 1) paid`;
    });
  } else if (demoRun) {
    fail("demo receipt checks", new Error("run has no receipt"));
  }

  await verify("demo run tx hashes recorded (create + pay)", async () => {
    const txs = deployment.txs?.[String(deployment.demoRunId)];
    assert.ok(txs, `deployments.txs["${deployment.demoRunId}"] missing`);
    assert.match(txs.create, hex64, "create tx hash missing/invalid");
    assert.match(txs.pay, hex64, "pay tx hash missing/invalid");
    return `create ${short(txs.create)}, pay ${short(txs.pay)}`;
  });
  if (deployment.txs?.[String(deployment.demoRunId)]) {
    const txs = deployment.txs[String(deployment.demoRunId)];
    await verifyTxSuccess("demo create tx confirmed on-chain", txs.create);
    await verifyTxSuccess("demo pay tx confirmed on-chain", txs.pay);
  }

  // ---- Refusal run --------------------------------------------------------
  await verify("refusalRunId run exists as created with no receipt and redstone_stale refusal", async () => {
    assert.ok(deployment.refusalRunId !== null && deployment.refusalRunId !== undefined, "refusalRunId is null");
    assert.notEqual(deployment.refusalRunId, deployment.demoRunId, "refusalRunId must differ from demoRunId");
    const run = await client.getRun(BigInt(deployment.refusalRunId));
    assert.ok(run, `refusal run ${deployment.refusalRunId} does not exist`);
    assert.equal(run.status, "created", `refusal run status ${run.status}`);
    assert.equal(run.receipt, null, "refusal run receipt must be null");
    assert.equal(run.organizer, deployment.admin, "refusal run organizer != admin");
    assert.ok(run.refusals.length >= 1, "refusal run has no recorded refusals");
    const stale = run.refusals.find((r) => r.reason === "redstone_stale");
    assert.ok(stale, `no redstone_stale refusal (reasons: ${run.refusals.map((r) => r.reason).join(",")})`);
    assert.equal(stale.redstoneMaxAge, 1, `refusal redstoneMaxAge ${stale.redstoneMaxAge} != 1`);
    assert.equal(stale.reflectorMaxAge, 900, `refusal reflectorMaxAge ${stale.reflectorMaxAge} != 900`);
    assert.equal(stale.maxDivergenceBps, 200, `refusal maxDivergenceBps ${stale.maxDivergenceBps} != 200`);
    assert.ok(run.entries.length >= 1, "refusal run has no entries");
    for (const e of run.entries) {
      assert.equal(e.status, "pending", `refusal entry ${e.index} status ${e.status} != pending`);
      assert.equal(e.stroops, 0n, `refusal entry ${e.index} stroops ${e.stroops} != 0`);
    }
    assert.equal(run.entries[0].usdCents, 100n, "refusal entry should be $1.00");
    assert.equal(run.entries[0].destination.kind, "wallet");
    assert.equal(run.entries[0].destination.address, deployment.sampleWinners.walletA);
    return `run #${run.id} "${run.name}" reason ${stale.reason} (redstoneMaxAge=${stale.redstoneMaxAge}s, reflectorPrice=${stale.reflectorPrice}, redstonePrice=${stale.redstonePrice}, redstoneTs=${stale.redstoneTs}, observedAt=${stale.observedAt}) entries pending/0 stroops`;
  });

  await verify("refusal run tx hashes recorded (create + pay + restore)", async () => {
    const txs = deployment.txs?.[String(deployment.refusalRunId)];
    assert.ok(txs, `deployments.txs["${deployment.refusalRunId}"] missing`);
    assert.match(txs.create, hex64, "create tx hash missing/invalid");
    assert.match(txs.pay, hex64, "pay tx hash missing/invalid");
    assert.match(txs.restore, hex64, "restore tx hash missing/invalid");
    const meta = deployment.refusalRun;
    assert.ok(meta, "deployment.refusalRun metadata missing");
    assert.equal(Number(meta.runId), Number(deployment.refusalRunId), "refusalRun.runId mismatch");
    assert.equal(meta.reason, "redstone_stale", "refusalRun.reason mismatch");
    return `create ${short(txs.create)}, pay ${short(txs.pay)}, restore ${short(txs.restore)}`;
  });
  if (deployment.txs?.[String(deployment.refusalRunId)]) {
    const txs = deployment.txs[String(deployment.refusalRunId)];
    await verifyTxSuccess("refusal create tx confirmed on-chain", txs.create);
    await verifyTxSuccess("refusal pay tx confirmed on-chain", txs.pay);
    await verifyTxSuccess("refusal restore tx confirmed on-chain", txs.restore);
  }

  // ---- Config restored ----------------------------------------------------
  await verify("limits restored to defaults after refusal drill", async () => {
    const cfg = await client.getConfig();
    assert.equal(cfg.reflectorMaxAge, 900);
    assert.equal(cfg.redstoneMaxAge, 21600);
    assert.equal(cfg.maxDivergenceBps, 200);
    return "900/21600/200";
  });

  console.log(`\nPurse smoke: ${passes} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log(`Failed checks: ${failures.join("; ")}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err?.stack || (typeof err === "object" ? JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : String(err)));
  process.exit(1);
});
