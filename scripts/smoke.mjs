#!/usr/bin/env node
// Read-only smoke check against the live testnet deployment. Requires no env
// or secrets. Exits 0 only when every assertion passes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Account, Address, Contract, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  ROOT,
  DEFAULT_LIMITS,
  REDSTONE,
  REFLECTOR,
  XLM_SAC,
  loadClientModule,
  transactionStatus,
  readDeployment,
  sha256Hex,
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
    assert.ok(hash, "tx hash not recorded in deployments/testnet.json");
    assert.match(hash, hex64, `invalid tx hash ${hash}`);
    const { status, source } = await transactionStatus(hash);
    assert.equal(status, "SUCCESS", `tx ${hash} status=${status}`);
    return `tx ${hash} SUCCESS (${source})`;
  });
}

/** Native XLM (SAC) balance of a Purse contract in stroops, via a read-only simulation. */
async function contractXlmBalance(dep, contractId) {
  const server = new rpc.Server(dep.rpcUrl);
  const op = new Contract(dep.xlmSac).call("balance", new Address(contractId).toScVal());
  // Simulation needs any existing source account; use the admin.
  const account = await server.getAccount(dep.admin);
  const tx = new TransactionBuilder(new Account(dep.admin, account.sequenceNumber()), {
    fee: "100",
    networkPassphrase: dep.networkPassphrase ?? Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`balance simulation failed: ${sim.error}`);
  return BigInt(scValToNative(sim.result.retval));
}

/** Days until the network archives a contract's settings, its code and the given runs. */
async function daysStored(dep, contract, runIds) {
  const server = new rpc.Server(dep.rpcUrl);
  const entry = (key) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({ contract: new Address(contract.contractId).toScAddress(), key, durability: xdr.ContractDataDurability.persistent }),
    );
  const keys = [
    entry(xdr.ScVal.scvLedgerKeyContractInstance()),
    xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(contract.wasmHash, "hex") })),
    ...runIds.map((id) => entry(xdr.ScVal.scvVec([nativeToScVal("Run", { type: "symbol" }), nativeToScVal(BigInt(id), { type: "u64" })]))),
  ];
  const { sequence } = await server.getLatestLedger();
  const found = await Promise.all(keys.map(async (key) => (await server.getLedgerEntries(key)).entries[0]));
  return found.map((e) => (e ? (e.liveUntilLedgerSeq - sequence) / 17_280 : 0));
}

/** Every run on a contract, and whether the XLM it holds is exactly the prizes still unclaimed. */
async function heldMatchesBalance(client, dep, contractId, firstRunId) {
  // Someone may be paying a run while we add them up, so look again before calling it wrong.
  let held;
  let balance;
  let runs = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const { nextRunId } = await client.getConfig();
    const ids = Array.from({ length: Number(nextRunId) - firstRunId }, (_, i) => BigInt(firstRunId + i));
    runs = [];
    for (let i = 0; i < ids.length; i += 8) runs.push(...(await Promise.all(ids.slice(i, i + 8).map((id) => client.getRun(id)))));
    held = runs.flatMap((run) => run?.entries ?? []).reduce((sum, e) => (e.status === "held" ? sum + e.stroops : sum), 0n);
    balance = await contractXlmBalance(dep, contractId);
    if (balance === held) break;
  }
  assert.ok(runs.every(Boolean), "a run number has no run");
  assert.equal(balance, held, `contract balance ${balance} != held stroops ${held}`);
  return `${runs.length} runs, contract holds ${balance} stroops = held claim entries`;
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

  // ---- Deployment artifacts -----------------------------------------------
  await verify("on-chain contract wasm sha256 equals deployments.wasmHash", async () => {
    const server = new rpc.Server(deployment.rpcUrl);
    const wasm = await server.getContractWasmByContractId(deployment.contractId);
    const hash = sha256Hex(Buffer.from(wasm));
    assert.equal(hash, deployment.wasmHash, `on-chain wasm ${hash} != deployments.wasmHash ${deployment.wasmHash}`);
    return `${wasm.length} bytes, sha256 ${short(hash)}`;
  });
  await verifyTxSuccess("wasm upload tx confirmed on-chain", deployment.txs?.wasmUpload);
  await verifyTxSuccess("the rate page's example payment is on-chain", deployment.rateExample?.tx);
  await verifyTxSuccess("contract deploy tx confirmed on-chain", deployment.deployTxHash);

  // ---- Demo run (fully paid in two rounds) --------------------------------
  await verify("demoRunId is recorded and fully paid with two receipts", async () => {
    assert.ok(deployment.demoRunId !== null && deployment.demoRunId !== undefined, "demoRunId is null");
    assert.ok(Number.isInteger(deployment.demoRunId), "demoRunId must be a number");
    const run = await client.getRun(BigInt(deployment.demoRunId));
    assert.ok(run, `run ${deployment.demoRunId} does not exist`);
    assert.equal(run.status, "paid", `run status ${run.status}`);
    assert.equal(run.receipts.length, 2, `expected 2 receipts, got ${run.receipts.length}`);
    assert.equal(run.receipt, run.receipts[1], "run.receipt must be the last round");
    assert.equal(run.organizer, deployment.demoOrganizer, "organizer != deployment.demoOrganizer");
    assert.equal(run.entries.length, 4, `expected 4 entries, got ${run.entries.length}`);
    assert.equal(run.totalUsdCents, 12000n, "totalUsdCents != $120.00");
    const paidUsd = run.receipts.reduce((a, r) => a + r.paidUsdCents, 0n);
    assert.equal(paidUsd, 12000n, `rounds paid ${usd(paidUsd)} != $120.00`);
    assert.deepEqual(run.entries.map((e) => e.status), ["paid", "paid", "held", "paid"], "per-entry statuses");
    return `run #${run.id} "${run.name}" organizer ${run.organizer.slice(0, 6)}… total ${usd(run.totalUsdCents)} paid ${usd(paidUsd)} in ${run.receipts.length} rounds`;
  });

  let demoRun = null;
  try {
    demoRun = await client.getRun(BigInt(deployment.demoRunId));
  } catch {
    /* earlier check reports */
  }
  if (demoRun && demoRun.receipts.length === 2) {
    const [round1, round2] = demoRun.receipts;
    await verify("each receipt: sums, median/divergence math and per-payout stroops = floor(cents*1e19/median)", async () => {
      for (const [n, receipt] of demoRun.receipts.entries()) {
        const sumUsd = receipt.payouts.reduce((a, p) => a + p.usdCents, 0n);
        const sumStroops = receipt.payouts.reduce((a, p) => a + p.stroops, 0n);
        assert.equal(receipt.paidUsdCents, sumUsd, `round ${n + 1}: paidUsdCents != sum payouts.usdCents`);
        assert.equal(receipt.paidStroops, sumStroops, `round ${n + 1}: paidStroops != sum payouts.stroops`);
        const expectedMedian = (receipt.rate.reflectorPrice + receipt.rate.redstonePrice) / 2n;
        const diff = receipt.rate.reflectorPrice >= receipt.rate.redstonePrice
          ? receipt.rate.reflectorPrice - receipt.rate.redstonePrice
          : receipt.rate.redstonePrice - receipt.rate.reflectorPrice;
        const expectedDiv = expectedMedian > 0n ? Number((diff * 10000n) / expectedMedian) : 0;
        assert.equal(receipt.rate.medianPrice, expectedMedian, `round ${n + 1}: median mismatch`);
        assert.equal(receipt.rate.divergenceBps, expectedDiv, `round ${n + 1}: divergence mismatch`);
        assert.ok(receipt.rate.divergenceBps <= receipt.rate.maxDivergenceBps, `round ${n + 1}: divergence above limit`);
        assert.ok(receipt.rate.observedAt - receipt.rate.reflectorTs <= receipt.rate.reflectorMaxAge, `round ${n + 1}: reflector older than limit`);
        assert.ok(receipt.rate.observedAt - receipt.rate.redstoneTs <= receipt.rate.redstoneMaxAge, `round ${n + 1}: redstone older than limit`);
        for (const p of receipt.payouts) {
          const expected = (p.usdCents * 10n ** 19n) / receipt.rate.medianPrice;
          assert.equal(p.stroops, expected, `round ${n + 1} payout ${p.entryIndex}: stroops != floor(usdCents*1e19/median)`);
          assert.ok(p.stroops > 0n, `round ${n + 1} payout ${p.entryIndex}: stroops not positive`);
          const entry = demoRun.entries[p.entryIndex];
          assert.equal(entry.usdCents, p.usdCents, `entry ${p.entryIndex} usdCents != payout`);
          assert.equal(entry.status, p.status, `entry ${p.entryIndex} status ${entry.status} != payout ${p.status}`);
          assert.equal(entry.stroops, p.stroops, `entry ${p.entryIndex} stroops != payout stroops`);
        }
      }
      assert.deepEqual(round1.payouts.map((p) => p.entryIndex), [0, 2, 3], "round 1 payout indices != [0,2,3]");
      assert.deepEqual(round1.payouts.map((p) => p.status), ["paid", "held", "paid"], "round 1 payout statuses");
      assert.deepEqual(round2.payouts.map((p) => p.entryIndex), [1], "round 2 payout indices != [1]");
      assert.equal(round2.payouts[0].status, "paid");
      assert.equal(round1.paidUsdCents, 10000n, "round 1 != $100.00");
      assert.equal(round2.paidUsdCents, 2000n, "round 2 != $20.00");
      assert.ok(round2.rate.observedAt >= round1.rate.observedAt, "round 2 observed before round 1");
      return `round 1 ${usd(round1.paidUsdCents)} @ median ${round1.rate.medianPrice} (${round1.rate.divergenceBps} bps), round 2 ${usd(round2.paidUsdCents)} @ median ${round2.rate.medianPrice} (${round2.rate.divergenceBps} bps)`;
    });

    await verify("conservation: sum of receipt stroops == sum of entry stroops (paid + held + claimed)", async () => {
      const receiptStroops = demoRun.receipts.reduce((a, r) => a + r.paidStroops, 0n);
      const accounted = demoRun.entries
        .filter((e) => e.status === "paid" || e.status === "held" || e.status === "claimed")
        .reduce((a, e) => a + e.stroops, 0n);
      assert.equal(receiptStroops, accounted, `receipts ${receiptStroops} != entries ${accounted}`);
      const sum = (status) => demoRun.entries.filter((e) => e.status === status).reduce((a, e) => a + e.stroops, 0n);
      return `receipts ${receiptStroops} stroops = paid ${sum("paid")} + held ${sum("held")} + claimed ${sum("claimed")}`;
    });

    await verify("demo entries match sampleWinners (wallet, fixed-address wallet, claim, muxed)", async () => {
      const w = deployment.sampleWinners;
      assert.ok(w?.walletC, "sampleWinners.walletC missing");
      const [e0, e1, e2, e3] = demoRun.entries;
      assert.equal(e0.destination.kind, "wallet");
      assert.equal(e0.destination.address, w.walletA);
      assert.equal(e0.status, "paid");
      assert.equal(e0.usdCents, 5000n);
      assert.equal(e1.destination.kind, "wallet");
      assert.equal(e1.destination.address, w.walletC, "entry 1 destination should be the fixed address walletC (not the exchange address)");
      assert.notEqual(e1.destination.address, w.exchangeBlocked);
      assert.equal(e1.status, "paid");
      assert.equal(e1.usdCents, 2000n);
      assert.ok(e1.stroops > 0n);
      assert.equal(e2.destination.kind, "claim");
      assert.equal(e2.destination.pubkeyHex.length, 64);
      assert.equal(e2.status, "held");
      assert.ok(e2.deadline > 0, "claim deadline must be > 0");
      assert.ok(e2.stroops > 0n, "held claim entry must reserve stroops > 0");
      assert.equal(e3.destination.kind, "muxed");
      assert.equal(e3.destination.address, w.walletB);
      assert.equal(e3.destination.id, 1n);
      assert.equal(e3.status, "paid");
      return `#0 wallet ${w.walletA.slice(0, 6)}… paid, #1 fixed address ${w.walletC.slice(0, 6)}… paid in round 2 (was exchange ${w.exchangeBlocked.slice(0, 6)}…), #2 claim held until ${e2.deadline}, #3 muxed M…${w.muxed.slice(-6)} paid`;
    });
  } else if (demoRun) {
    fail("demo receipt checks", new Error(`run has ${demoRun.receipts.length} receipts, expected 2`));
  }

  await verify("demo run tx hashes recorded (create, pay, setDestination, pay2)", async () => {
    const txs = deployment.txs?.[String(deployment.demoRunId)];
    assert.ok(txs, `deployments.txs["${deployment.demoRunId}"] missing`);
    for (const k of ["create", "pay", "setDestination", "pay2"]) assert.match(txs[k], hex64, `${k} tx hash missing/invalid`);
    return `create ${short(txs.create)}, pay ${short(txs.pay)}, setDestination ${short(txs.setDestination)}, pay2 ${short(txs.pay2)}`;
  });
  if (deployment.txs?.[String(deployment.demoRunId)]) {
    const txs = deployment.txs[String(deployment.demoRunId)];
    await verifyTxSuccess("demo create tx confirmed on-chain", txs.create);
    await verifyTxSuccess("demo pay (round 1) tx confirmed on-chain", txs.pay);
    await verifyTxSuccess("demo set_destination tx confirmed on-chain", txs.setDestination);
    await verifyTxSuccess("demo pay (round 2) tx confirmed on-chain", txs.pay2);
  }

  // ---- README --------------------------------------------------------------
  await verify("every transaction linked in README.md has the outcome it claims", async () => {
    const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    const hashes = [...new Set([...readme.matchAll(/\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]))];
    assert.ok(hashes.length > 0, "no transaction links found");
    // Shown on purpose: 40 winners at once fails.
    const tooBig = Object.values(deployment.txs).flatMap((t) => (typeof t === "object" && t.tooBig ? [t.tooBig] : []));
    const wrong = [];
    for (const hash of hashes) {
      const { status } = await transactionStatus(hash);
      if (status !== (tooBig.includes(hash) ? "FAILED" : "SUCCESS")) wrong.push(`${short(hash)} ${status}`);
    }
    assert.deepEqual(wrong, []);
    return `${hashes.length} transactions${hashes.some((h) => tooBig.includes(h)) ? ", one of them a failure shown on purpose" : ""}`;
  });

  // ---- Contract balance --------------------------------------------------
  await verify("contract XLM balance equals the sum of held stroops across all runs", () =>
    heldMatchesBalance(client, deployment, deployment.contractId, deployment.firstRunId ?? 1),
  );

  // ---- Storage lifetime ---------------------------------------------------
  await verify("storage: the contract, its code and the example runs are kept long enough", async () => {
    const [instance, code, demo, refusal] = await daysStored(deployment, deployment, [deployment.demoRunId, deployment.refusalRunId]);
    const text = `settings ${instance.toFixed(1)}, code ${code.toFixed(1)}, run #${deployment.demoRunId} ${demo.toFixed(1)}, run #${deployment.refusalRunId} ${refusal.toFixed(1)} days left`;
    // The longest claim deadline is 90 days.
    assert.ok(Math.min(instance, code) > 90, text);
    assert.ok(Math.min(demo, refusal) > 0, text);
    return text;
  });

  // ---- Earlier contracts: their runs keep working ---------------------------
  for (const old of deployment.previousContracts ?? []) {
    const name = `earlier contract ${old.contractId.slice(0, 6)}…`;
    await verify(`${name}: its example runs still open by number, on that contract`, async () => {
      const direct = new PurseClient({ contractId: old.contractId });
      const found = [];
      const last = Number((await direct.getConfig()).nextRunId) - 1;
      for (const id of Object.keys(deployment.txs).map(Number).filter((n) => n >= old.firstRunId && n <= last)) {
        const run = await client.getRun(BigInt(id)); // the app's client, which picks the contract
        assert.ok(run, `run ${id} does not exist`);
        assert.deepEqual(run, await direct.getRun(BigInt(id)), `run ${id} was read from the wrong contract`);
        found.push(id);
      }
      assert.ok(found.length > 0, "no recorded runs");
      return `runs ${found.join(", ")}`;
    });
    await verify(`${name}: holds exactly its unclaimed prizes`, () =>
      heldMatchesBalance(new PurseClient({ contractId: old.contractId }), deployment, old.contractId, old.firstRunId),
    );
  }

  // ---- Refusal run --------------------------------------------------------
  await verify("refusalRunId run exists as created with no receipt and redstone_stale refusal", async () => {
    assert.ok(deployment.refusalRunId !== null && deployment.refusalRunId !== undefined, "refusalRunId is null");
    assert.notEqual(deployment.refusalRunId, deployment.demoRunId, "refusalRunId must differ from demoRunId");
    const run = await client.getRun(BigInt(deployment.refusalRunId));
    assert.ok(run, `refusal run ${deployment.refusalRunId} does not exist`);
    assert.equal(run.status, "created", `refusal run status ${run.status}`);
    assert.equal(run.receipt, null, "refusal run receipt must be null");
    assert.deepEqual(run.receipts, [], "refusal run must have no receipts");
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

  await verify("refusal run tx hashes recorded (arm + create + pay + restore)", async () => {
    const txs = deployment.txs?.[String(deployment.refusalRunId)];
    assert.ok(txs, `deployments.txs["${deployment.refusalRunId}"] missing`);
    assert.match(txs.arm, hex64, "arm tx hash missing/invalid");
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
    await verifyTxSuccess("refusal arm (set_limits 900/1/200) tx confirmed on-chain", txs.arm);
    await verifyTxSuccess("refusal create tx confirmed on-chain", txs.create);
    await verifyTxSuccess("refusal pay tx confirmed on-chain", txs.pay);
    await verifyTxSuccess("refusal restore tx confirmed on-chain", txs.restore);
  }

  // ---- Clasp (locked prize money) -----------------------------------------
  const clasp = deployment.clasp;
  if (clasp) {
    await verify("clasp: on-chain wasm sha256 equals clasp.wasmHash", async () => {
      const server = new rpc.Server(deployment.rpcUrl);
      const wasm = await server.getContractWasmByContractId(clasp.contractId);
      const hash = sha256Hex(Buffer.from(wasm));
      assert.equal(hash, clasp.wasmHash, `on-chain wasm ${hash} != clasp.wasmHash ${clasp.wasmHash}`);
      return `${wasm.length} bytes, sha256 ${short(hash)}`;
    });
    await verify("clasp: the example lock is paid by the recorded run, which the clasp contract organized", async () => {
      assert.ok(clasp.example, "clasp.example is not recorded");
      const { ClaspClient } = await import("../packages/client/src/clasp.ts");
      const lock = await new ClaspClient().getLock(BigInt(clasp.example.lockId));
      assert.ok(lock, `lock ${clasp.example.lockId} does not exist`);
      assert.equal(lock.state.kind, "paid", `lock state ${lock.state.kind}`);
      assert.equal(Number(lock.state.runId), Number(clasp.example.runId), "the lock was paid by another run");
      const run = await client.getRun(BigInt(clasp.example.runId));
      assert.ok(run, `run ${clasp.example.runId} does not exist`);
      assert.equal(run.organizer, clasp.contractId, "run organizer is not the clasp contract");
      return `lock ${lock.id} paid run #${run.id}, organizer ${run.organizer.slice(0, 6)}…`;
    });
    const { ClaspClient } = await import("../packages/client/src/clasp.ts");
    const { forgedSheet, sealSheet } = await import("../packages/client/src/ballot.ts");
    const { ranking } = await import("../apps/web/src/lib/sealedView.ts");
    const locks = new ClaspClient();
    for (const [what, example] of [["judged in secret", clasp.juryExample], ["without the judge who stayed away", clasp.awayExample]])
      await verify(`clasp: the lock ${what} paid the prizes in the order of the contract's own totals`, async () => {
        const id = BigInt(example.lockId);
        const [lock, ballot, totals] = await Promise.all([locks.getLock(id), locks.getBallot(id), locks.totals(id)]);
        assert.equal(Number(lock.state.runId), example.runId, "paid by another run");
        const run = await client.getRun(BigInt(example.runId));
        assert.equal(run.organizer, clasp.contractId);
        const places = ranking(totals, ballot.entries.map((e) => e.label), run);
        assert.ok(places.every((p, i) => i === 0 || (p.total <= places[i - 1].total && p.cents <= places[i - 1].cents)), "a lower total got more");
        assert.equal(places.reduce((sum, p) => sum + p.cents, 0n), lock.promisedCents, "not the whole promise");
        return places.map((p) => `${p.place}. ${ballot.entries[p.entry].label} ${p.total}`).join(", ");
      });
    await verify("clasp: takes an honest sheet from the browser's code, and refuses the best forgery of an 11", async () => {
      const id = BigInt(clasp.exhibit.lockId);
      const ballot = await locks.getBallot(id);
      const seat = locks.seat(id, clasp.exhibit.judge, ballot);
      const scores = ballot.entries.map(() => ballot.top);
      assert.equal(await locks.checkSheet(id, seat.judge, sealSheet(seat, clasp.exhibit.secretHex, scores)), true, "an honest sheet was refused");
      assert.equal(await locks.checkSheet(id, seat.judge, forgedSheet(seat, clasp.exhibit.secretHex, scores.map((s, e) => (e === 0 ? s + 1 : s)))), false, "an 11 was taken");
      return `lock ${id}, ${ballot.entries.length} entries, scores 0 to ${ballot.top}`;
    });
    for (const [kind, example] of Object.entries({ list: clasp.example, jury: clasp.juryExample, away: clasp.awayExample, exhibit: clasp.exhibit }))
      for (const [name, hash] of Object.entries(example?.txs ?? {})) await verifyTxSuccess(`clasp ${kind} ${name} tx confirmed on-chain`, hash);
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
