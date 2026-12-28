#!/usr/bin/env node
// The demo without a browser: makes a run on the deployed contract, checks the addresses with the app's own
// code, pays, and reads the receipt back. Testnet only.
//
//   npm run demo              a throwaway organizer (or the key in .env) pays the three winners who are ready.
//                             The claim link is printed and stored nowhere.
//   npm run demo:seed         the recorded story: then the blocked address is fixed and paid in a second round.
//                             Needs the demo organizer's key, throws the claim key away, and writes the run and
//                             its transactions to deployments/testnet.json.
import assert from "node:assert/strict";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { explorerTxUrl, fundWallet, keypairSigner, loadClientModule, loadEnvIfPresent, readDeployment, writeDeployment } from "./lib.mjs";

const seed = process.argv.includes("--seed");
const NAME = "Stellar Hacks: Full Orbit, demo payout";
const CLAIM_DAYS = 90;
const FIXED = 1; // Chidi E., whose exchange address is blocked

const statuses = (run) => run.entries.map((e) => e.status).join(" ");

async function main() {
  loadEnvIfPresent();
  const deployment = readDeployment();
  const secret = process.env.DEMO_ORGANIZER_SECRET;
  if (seed && !secret) throw new Error("demo:seed needs DEMO_ORGANIZER_SECRET in .env");

  const { PurseClient } = await loadClientModule();
  const { checkDestination, isReady } = await import("../apps/web/src/lib/readiness.ts");
  const { claimPubkeyHexForSecret } = await import("../apps/web/src/lib/claim.ts");
  const { formatRate, formatUsdCents, formatXlm } = await import("../apps/web/src/lib/format.ts");
  const { verifyReceipt } = await import("../apps/web/src/lib/verifyReceipt.ts");

  // Anyone can organize a run, so without a key a new testnet account does it.
  const key = secret ? Keypair.fromSecret(secret) : Keypair.random();
  const organizer = key.publicKey();
  if (secret) assert.equal(organizer, deployment.demoOrganizer, "DEMO_ORGANIZER_SECRET isn't the key of the recorded demo organizer");
  else {
    console.log("No key needed: the testnet faucet is funding a new organizer.");
    await fundWallet(organizer);
  }
  console.log(`Organizer  ${organizer}\n`);

  const client = new PurseClient({ publicKey: organizer, signTransaction: keypairSigner(key, TransactionBuilder, deployment.networkPassphrase) });
  const { walletA, walletB, walletC, exchangeBlocked } = deployment.sampleWinners;
  const claimSecret = Keypair.random().secret();
  const wallet = (address) => ({ kind: "wallet", address });
  const deadline = Math.floor(Date.now() / 1000) + CLAIM_DAYS * 86_400;
  const winners = [
    { label: "Ada O.", usdCents: 5000n, destination: wallet(walletA) },
    { label: "Chidi E.", usdCents: 2000n, destination: wallet(exchangeBlocked) },
    { label: "Lagos student", usdCents: 3000n, destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(claimSecret) }, deadline },
    { label: "Tomi A.", usdCents: 2000n, destination: { kind: "muxed", address: walletB, id: 1n } },
  ];

  console.log("1. Check the addresses");
  const checks = await Promise.all(winners.map((w) => checkDestination({ destination: w.destination, label: w.label, deadline: w.deadline ?? 0 }, { horizonUrl: deployment.horizonUrl })));
  checks.forEach((c, i) => console.log(`   ${winners[i].label.padEnd(14)} ${formatUsdCents(winners[i].usdCents).padStart(7)}  ${c.status.padEnd(8)} ${c.detail}`));
  assert.ok(!checks.some((c) => c.status === "error"), "an address couldn't be checked, so nothing was saved or paid; try again");
  const ready = checks.flatMap((c, i) => (isReady(c) ? [i] : []));
  assert.deepEqual(ready, [0, 2, 3], "everyone but the exchange address should be ready");

  const txs = {};
  const did = (name, hash) => {
    txs[name] = hash;
    console.log(`   ${explorerTxUrl(hash)}`);
  };
  async function pay(name, runId, entryIndices) {
    const { outcome, txHash } = await client.payRun({ organizer, runId, entryIndices });
    did(name, txHash);
    if (outcome.status !== "paid") throw new Error(`The contract refused to pay (${outcome.refusal.reason}). Nobody was paid. Try again when both prices are fresh.`);
    return outcome.receipt;
  }

  const { runId, txHash } = await client.createRun({ organizer, name: NAME, entries: winners });
  console.log(`\n2. Save run ${runId}`);
  did("create", txHash);
  console.log(`\n3. Pay the ${ready.length} who are ready`);
  const first = await pay("pay", runId, ready);
  for (const p of first.payouts) console.log(`   ${winners[p.entryIndex].label.padEnd(14)} ${formatUsdCents(p.usdCents).padStart(7)}  ${formatXlm(p.stroops)} XLM`);
  const { reflectorPrice, redstonePrice, medianPrice } = first.rate;
  console.log(`   Reflector $${formatRate(reflectorPrice)}, RedStone $${formatRate(redstonePrice)}, midpoint $${formatRate(medianPrice)} per XLM`);

  if (seed) {
    console.log(`\n4. Fix ${winners[FIXED].label}'s address and pay them`);
    did("setDestination", (await client.setDestination({ organizer, runId, entryIndex: FIXED, destination: wallet(walletC) })).txHash);
    await pay("pay2", runId, [FIXED]);
  }

  const run = await client.getRun(runId);
  assert.equal(statuses(run), seed ? "paid paid held paid" : "paid pending held paid");
  const recomputed = verifyReceipt(run, deployment, await client.getRunBytes(runId));
  const failed = recomputed.filter((c) => !c.ok);
  assert.equal(failed.length, 0, `the receipt doesn't add up: ${failed.map((c) => c.label).join("; ")}`);
  const site = (process.env.PUBLIC_APP_URL || "https://purse-lime.vercel.app").replace(/\/+$/, "");
  console.log(`\nRead back from the contract and recomputed: all ${recomputed.length} checks pass.`);
  console.log(`Receipt     ${site}/r/${runId}`);

  if (seed) {
    deployment.demoRunId = Number(runId);
    deployment.txs[runId] = txs;
    writeDeployment(deployment);
    console.log("Recorded in deployments/testnet.json. The claim key was thrown away; the organizer can take that prize back after its deadline.");
  } else {
    console.log(`Claim link  ${site}/c/${runId}/2#${claimSecret}`);
    console.log("            Open it as the Lagos student. Whoever opens it first can claim.");
  }
}

main().catch((e) => {
  console.error(`\n${e instanceof Error ? e.message : JSON.stringify(e)}`);
  process.exitCode = 1;
});
