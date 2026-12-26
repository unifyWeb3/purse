#!/usr/bin/env node
// Create and pay a fresh demo run on the deployed Purse contract. Uses the demo
// organizer key from .env if set, otherwise a throwaway friendbot account. Prints a JSON summary (never writes
// secrets to disk; the claim link secret appears only on stdout).
//
//   node scripts/demo.mjs          fresh 3-of-4 run for the judge flow (pays the 3 ready entries; the
//                                  exchange-blocked entry stays pending)
//   node scripts/demo.mjs --seed   the full recorded story: pay the 3 ready entries, set_destination on
//                                  the exchange-blocked entry to a personal wallet (sampleWinners.walletC),
//                                  pay it in a second round -> fully paid, 2 receipts; records every tx in
//                                  deployments/testnet.json
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Keypair, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  ROOT,
  explorerContractUrl,
  explorerTxUrl,
  horizonAccount,
  jsonReplacer,
  keypairSigner,
  loadClientModule,
  loadEnvIfPresent,
  readDeployment,
  writeDeployment,
} from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const seed = args.has("--seed");

const SNAPSHOT_PATH = path.join(ROOT, "deployments", "memo-required.snapshot.json");
const DEMO_NAME = "Stellar Hacks: Full Orbit — demo payout";
const DEMO_ENTRIES = [
  { label: "Ada O.", usdCents: 5000n },
  { label: "Chidi E.", usdCents: 2000n },
  { label: "Lagos student", usdCents: 3000n },
  { label: "Tomi A.", usdCents: 2000n },
];

async function loadBlocklist() {
  if (fs.existsSync(SNAPSHOT_PATH)) {
    const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
    const addresses = new Set((snap.addresses ?? snap.records?.map((r) => r.address) ?? []).map(String));
    if (addresses.size > 0) return { addresses, source: `${snap.source} snapshot ${snap.snapshotDate}` };
  }
  const res = await fetch("https://api.stellar.expert/explorer/directory?tag%5B%5D=memo-required&limit=1000", {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Could not load memo-required list: HTTP ${res.status}`);
  const json = await res.json();
  const addresses = new Set((json._embedded?.records ?? []).map((r) => r.address));
  return { addresses, source: "StellarExpert Open Directory (live)" };
}

/**
 * Mirrors the browser address check (contract-api §5):
 * - wallet: blocklist → blocked; missing Horizon account → blocked; otherwise ready
 * - muxed: underlying G in blocklist → blocked; otherwise ready
 * - claim: ready (held by contract for the claim link)
 */
async function addressCheck(entries, blocklist) {
  const rows = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const d = e.destination;
    if (d.kind === "wallet") {
      if (blocklist.addresses.has(d.address)) {
        rows.push({ index: i, label: e.label, destination: d, status: "blocked", reason: "exchange deposit address (memo-required)" });
      } else {
        const acc = await horizonAccount(d.address);
        rows.push({
          index: i,
          label: e.label,
          destination: d,
          status: acc && acc.data?.["config.memo_required"] !== "MQ==" ? "ready" : "blocked",
          reason: !acc ? "account not found on testnet" : acc.data?.["config.memo_required"] === "MQ==" ? "account asks for a memo" : "account exists",
        });
      }
    } else if (d.kind === "muxed") {
      const listed = blocklist.addresses.has(d.address);
      const blocked = listed || !(await horizonAccount(d.address));
      rows.push({
        index: i,
        label: e.label,
        destination: d,
        status: blocked ? "blocked" : "ready",
        reason: listed ? "underlying account is on memo-required list" : blocked ? "account not found on testnet" : "muxed address accepted; the payout carries its id",
      });
    } else {
      rows.push({ index: i, label: e.label, destination: d, status: "ready", reason: "claim link — held by contract until deadline" });
    }
  }
  return rows;
}

async function main() {
  loadEnvIfPresent();
  const deployment = readDeployment();
  if (!deployment.contractId) throw new Error("deployments/testnet.json has no contractId; run `npm run deploy` first");
  const secret = process.env.DEMO_ORGANIZER_SECRET;
  if (seed && !secret) throw new Error("--seed needs DEMO_ORGANIZER_SECRET (the demoOrganizer key) in .env");
  // Anyone can organize a run, so without a key we make a throwaway friendbot account.
  const organizerKey = secret ? Keypair.fromSecret(secret) : Keypair.random();
  const organizer = organizerKey.publicKey();
  if (secret) {
    assert.equal(organizer, deployment.demoOrganizer, "DEMO_ORGANIZER_SECRET does not match deployments.testnet.json demoOrganizer");
  } else {
    console.log(`No key in .env: funding a throwaway testnet organizer ${organizer} with friendbot...`);
    const res = await fetch(`https://friendbot.stellar.org/?addr=${organizer}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`friendbot HTTP ${res.status}; try again in a minute`);
  }

  const { PurseClient } = await loadClientModule();
  const client = new PurseClient({
    publicKey: organizer,
    signTransaction: keypairSigner(organizerKey, TransactionBuilder, deployment.networkPassphrase),
  });
  assert.equal(client.contractId, deployment.contractId);

  const w = deployment.sampleWinners;
  assert.ok(w?.walletA && w?.walletB && w?.muxed && w?.exchangeBlocked, "deployments.testnet.json sampleWinners missing");
  const claimKey = Keypair.random();
  const claimPubkeyHex = Buffer.from(StrKey.decodeEd25519PublicKey(claimKey.publicKey())).toString("hex");
  const deadline = Math.floor(Date.now() / 1000) + 90 * 24 * 60 * 60;

  const entries = [
    { ...DEMO_ENTRIES[0], destination: { kind: "wallet", address: w.walletA } },
    { ...DEMO_ENTRIES[1], destination: { kind: "wallet", address: w.exchangeBlocked } },
    { ...DEMO_ENTRIES[2], destination: { kind: "claim", pubkeyHex: claimPubkeyHex }, deadline },
    { ...DEMO_ENTRIES[3], destination: { kind: "muxed", address: w.walletB, id: 1n } },
  ];

  const blocklist = await loadBlocklist();
  const rows = await addressCheck(entries, blocklist);
  const readyIndices = rows.filter((r) => r.status === "ready").map((r) => r.index);
  const blockedIndices = rows.filter((r) => r.status === "blocked").map((r) => r.index);
  assert.deepEqual(readyIndices, [0, 2, 3], `expected readyIndices [0,2,3], got ${JSON.stringify(readyIndices)} (${JSON.stringify(rows, jsonReplacer)})`);
  assert.deepEqual(blockedIndices, [1], `expected blockedIndices [1], got ${JSON.stringify(blockedIndices)}`);
  assert.equal(rows[1].reason, "exchange deposit address (memo-required)");

  const { runId, txHash: createTxHash } = await client.createRun({
    organizer,
    name: DEMO_NAME,
    entries,
  });
  const { outcome, txHash: payTxHash } = await client.payRun({
    organizer,
    runId,
    entryIndices: readyIndices,
  });
  if (outcome.status !== "paid") {
    throw new Error(`Demo run was refused (${outcome.refusal.reason}); no money moved. Try again when both oracle feeds are fresh.`);
  }

  let run = await client.getRun(runId);
  assert.ok(run, "getRun returned null right after paying");
  assert.equal(run.status, "paid");
  assert.equal(run.receipts.length, 1, "expected one receipt after round 1");
  assert.equal(run.receipts[0].paidUsdCents, 10000n, "round 1 paidUsdCents should be $100.00 (ready entries only)");
  assert.equal(run.totalUsdCents, 12000n, "totalUsdCents should be $120.00");
  assert.deepEqual(run.entries.map((e) => e.status), ["paid", "pending", "held", "paid"]);

  const txs = { create: createTxHash, pay: payTxHash };
  let secondRound = null;
  if (seed) {
    // The exchange-blocked winner supplies a personal wallet; the organizer fixes the destination and pays only that entry.
    assert.ok(w.walletC, "deployments.testnet.json sampleWinners.walletC missing (run deploy --redeploy or add a funded G account)");
    assert.ok(await horizonAccount(w.walletC), "sampleWinners.walletC is not funded on testnet");
    const set = await client.setDestination({
      organizer,
      runId,
      entryIndex: 1,
      destination: { kind: "wallet", address: w.walletC },
    });
    txs.setDestination = set.txHash;
    const second = await client.payRun({ organizer, runId, entryIndices: [1] });
    if (second.outcome.status !== "paid") {
      throw new Error(`Second payment round was refused (${second.outcome.refusal.reason}); entry 1 still pending with destination fixed. Re-run payRun for entry 1.`);
    }
    txs.pay2 = second.txHash;
    secondRound = second.outcome.receipt;
    run = await client.getRun(runId);
    assert.ok(run, "getRun returned null after round 2");
    assert.equal(run.receipts.length, 2, "expected two receipts after round 2");
    assert.deepEqual(run.entries.map((e) => e.status), ["paid", "paid", "held", "paid"]);
    assert.equal(run.entries[1].destination.kind, "wallet");
    assert.equal(run.entries[1].destination.address, w.walletC);
    const totalPaid = run.receipts.reduce((a, r) => a + r.paidUsdCents, 0n);
    assert.equal(totalPaid, 12000n, "both rounds together should pay $120.00");
    const receiptStroops = run.receipts.reduce((a, r) => a + r.paidStroops, 0n);
    const entryStroops = run.entries.reduce((a, e) => a + e.stroops, 0n);
    assert.equal(receiptStroops, entryStroops, "receipt stroops must equal entry stroops (conservation)");
  }
  const receipt = run.receipts[0];

  const baseUrl = (process.env.PUBLIC_APP_URL || "https://purse-lime.vercel.app").replace(/\/+$/, "");
  const receiptUrl = `${baseUrl}/r/${runId}`;
  const claimUrl = `${baseUrl}/c/${runId}/2#${claimKey.secret()}`;

  let updatedDeployment = false;
  if (seed || deployment.demoRunId === null || deployment.demoRunId === undefined) {
    deployment.demoRunId = Number(runId);
    deployment.txs = deployment.txs ?? {};
    deployment.txs[String(runId)] = { ...txs };
    writeDeployment(deployment);
    updatedDeployment = true;
  }

  const summary = {
    name: run.name,
    runId: runId.toString(),
    status: run.status,
    organizer,
    readyIndices,
    blockedIndices,
    totalUsdCents: run.totalUsdCents.toString(),
    receiptCount: run.receipts.length,
    paidUsdCents: run.receipts.reduce((a, r) => a + r.paidUsdCents, 0n).toString(),
    paidStroops: run.receipts.reduce((a, r) => a + r.paidStroops, 0n).toString(),
    secondRound: secondRound
      ? {
          paidUsdCents: secondRound.paidUsdCents.toString(),
          paidStroops: secondRound.paidStroops.toString(),
          medianPrice: secondRound.rate.medianPrice.toString(),
          payouts: secondRound.payouts.map((p) => ({ entryIndex: p.entryIndex, stroops: p.stroops.toString(), status: p.status })),
        }
      : null,
    receipt: {
      medianPrice: receipt.rate.medianPrice.toString(),
      divergenceBps: receipt.rate.divergenceBps,
      reflectorPrice: receipt.rate.reflectorPrice.toString(),
      redstonePrice: receipt.rate.redstonePrice.toString(),
      reflectorTs: receipt.rate.reflectorTs,
      redstoneTs: receipt.rate.redstoneTs,
      observedAt: receipt.rate.observedAt,
      payouts: receipt.payouts.map((p) => ({
        entryIndex: p.entryIndex,
        label: run.entries[p.entryIndex]?.label,
        usdCents: p.usdCents.toString(),
        stroops: p.stroops.toString(),
        status: p.status,
      })),
    },
    entries: run.entries.map((e) => ({ index: e.index, label: e.label, usdCents: e.usdCents.toString(), status: e.status, stroops: e.stroops.toString() })),
    addressCheck: rows.map((r) => ({
      index: r.index,
      label: r.label,
      status: r.status,
      reason: r.reason,
      destination:
        r.destination.kind === "muxed"
          ? { kind: "muxed", address: w.muxed, base: r.destination.address, id: r.destination.id.toString() }
          : r.destination,
    })),
    blocklistSource: blocklist.source,
    txs,
    receiptUrl,
    claim: {
      entryIndex: 2,
      pubkeyHex: claimPubkeyHex,
      deadline,
      claimUrl: seed ? null : claimUrl,
      note: seed ? "seed run: claim secret discarded; the held entry is reclaimable by the organizer after the deadline" : undefined,
    },
    explorer: {
      contract: explorerContractUrl(client.contractId),
      createTx: explorerTxUrl(createTxHash),
      payTx: explorerTxUrl(payTxHash),
      ...(txs.setDestination ? { setDestinationTx: explorerTxUrl(txs.setDestination), pay2Tx: explorerTxUrl(txs.pay2) } : {}),
    },
    updatedDeployment,
  };

  console.log(
    seed
      ? `Purse demo run #${runId} fully paid in 2 rounds: 3 ready winners $100.00, then the fixed-address winner $20.00 (total $120.00; 1 claim held)`
      : `Purse demo run #${runId} paid: 3 ready winners paid $100.00 (total entries $120.00; 1 blocked, 1 claim held)`,
  );
  console.log(`  receipt: ${receiptUrl}`);
  console.log(seed ? "  claim:   (seed run: claim secret discarded)" : `  claim:   ${claimUrl}`);
  console.log(`  txs:     ${Object.entries(txs).map(([k, v]) => `${k} ${v}`).join(" | ")}`);
  console.log(JSON.stringify(summary, jsonReplacer, 2));
}

main().catch((err) => {
  console.error(err?.stack || (typeof err === "object" ? JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : String(err)));
  process.exit(1);
});
