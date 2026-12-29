#!/usr/bin/env node
// A judging nobody can look into, from the terminal: prize money is locked, three judges seal their scores, the
// contract adds the sheets up without opening any, and the highest totals are paid. Testnet only, no key needed.
//   npm run jury-demo              three judges, three entries
//   npm run jury-demo -- --away    the third judge never scores, so the others count without them (takes 3 minutes)
//   npm run jury-demo -- --exhibit makes the practice lock of the site: the first judge's secret is written down for
//                                  everybody, so that anyone can try to forge a sheet without giving a real one away
//   npm run jury-demo -- --record  keeps this one as the recorded example in deployments/testnet.json
// JUDGES, ENTRIES and PRIZES change the size, up to 9, 16 and 16.
import assert from "node:assert/strict";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { softPasskey } from "./clasp-demo.mjs";
import { explorerTxUrl, fundWallet, keypairSigner, loadClientModule, readDeployment, writeDeployment } from "./lib.mjs";

const away = process.argv.includes("--away");
const { PurseClient } = await loadClientModule();
const { ClaspClient, rawSignature } = await import("../packages/client/src/clasp.ts");
const { ballotKeys, coverFor, newBallotSecret, sealSheet, sheetChallenge } = await import("../packages/client/src/ballot.ts");
const { formatXlm } = await import("../apps/web/src/lib/format.ts");
const deployment = readDeployment();
const size = Number(process.env.ENTRIES ?? 3);
const seats = Number(process.env.JUDGES ?? 3);
const txs = {};
const step = (n, text, hash) => console.log(`\n${n}. ${text}${hash ? `\n   ${explorerTxUrl(hash)}` : ""}`);
const took = async (work) => {
  const t = performance.now();
  return [await work(), Math.round(performance.now() - t)];
};

const sponsor = Keypair.random();
console.log("No key needed: the testnet faucet is funding a new sponsor.");
await fundWallet(sponsor.publicKey());
const clasp = new ClaspClient({ publicKey: sponsor.publicKey(), signTransaction: keypairSigner(sponsor, TransactionBuilder, deployment.networkPassphrase), resendRejected: true });
const purse = new PurseClient();

// The passkeys and the secrets are made here and thrown away.
const judges = Array.from({ length: seats }, (_, i) => {
  const passkey = softPasskey();
  const secret = newBallotSecret();
  return { name: ["Ife", "Bayo", "Kemi"][i] ?? `Judge ${i + 1}`, secret, ...passkey, ...ballotKeys(secret, passkey.keyHex, 8 < size ? size : 8) };
});
const { walletA, walletB, walletC } = deployment.sampleWinners;
const muxedOf = (address, id) => ({ kind: "muxed", address, id });
const entries = Array.from({ length: size }, (_, i) => ({ label: ["Solar Ledger", "Market Day", "Clinic Queue"][i] ?? `Entry ${i + 1}`, destination: i < 3 ? { kind: "wallet", address: [walletA, walletB, walletC][i] } : muxedOf(walletB, BigInt(i)) }));
const prizes = process.env.PRIZES ? Array.from({ length: Number(process.env.PRIZES) }, (_, i) => 1_000n - BigInt(i) * 10n) : [1_500n, 1_000n, 500n].slice(0, size);
const promise = prizes.reduce((a, b) => a + b, 0n);
const rate = await purse.getRate();
assert.equal(rate.status, "fresh", "Purse trusts no price right now");
const stroops = (((promise * 10n ** 19n) / rate.proof.medianPrice) * 11n) / 10n;
const exhibit = process.argv.includes("--exhibit");
const decideBy = Math.floor(Date.now() / 1000) + (away ? 150 : exhibit ? 149 * 86_400 : 7 * 86_400);

const { id, txHash } = await clasp.lockSealed({ sponsor: sponsor.publicKey(), name: "A sealed judging, an example", judges, needed: 2, decideBy, stroops, entries, prizes, top: 10 });
txs.lock = txHash;
step(1, `Lock ${id}: ${formatXlm(stroops)} XLM for $${promise / 100n} of prizes. ${size} entries, ${seats} judges and the split are fixed now`, txHash);
const ballot = await clasp.getBallot(id);
assert.deepEqual(ballot.entries.map((e) => e.label), entries.map((e) => e.label));

if (exhibit) {
  deployment.clasp.exhibit = { lockId: Number(id), judge: 0, secretHex: judges[0].secret, txs };
  writeDeployment(deployment);
  console.log("Written to deployments/testnet.json as the practice lock.");
  process.exit(0);
}

const scores = judges.map((_, j) => entries.map((_, e) => [[9, 6, 7], [8, 9, 4], [10, 7, 6]][j]?.[e] ?? (j * 3 + e * 5) % 11));
const here = judges.map((_, j) => j).filter((j) => !(away && j === 2));
for (const j of here) {
  const seat = clasp.seat(id, j, ballot);
  const [sheet, ms] = await took(() => sealSheet(seat, judges[j].secret, scores[j]));
  if (j === 0) {
    const bent = Uint8Array.from(sheet);
    bent[63] ^= 1;
    assert.notEqual(await clasp.checkSheet(id, j, bent).catch(() => false), true, "a changed sheet was taken");
    assert.equal(await clasp.totals(id).catch(() => null), null, "totals before everyone has scored");
  }
  const cast = await clasp.cast({ id, judge: j, sheet, assertion: judges[j].approve(sheetChallenge(seat, sheet), rawSignature) });
  txs[`cast${j}`] = cast.txHash;
  const kept = await clasp.getSheet(id, j);
  step(2, `${judges[j].name} sealed ${scores[j].join(", ")} in ${ms} ms. ${sheet.length} bytes were checked; the chain keeps ${kept.slice(0, 32)}…`, cast.txHash);
}

if (away) {
  const wait = decideBy + 6 - Math.floor(Date.now() / 1000);
  console.log(`\n${judges[2].name} doesn't score. The time runs out in ${wait} seconds.`);
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait) * 1000));
  for (const j of here) {
    const { txHash: hash } = await clasp.cover(id, j, coverFor(clasp.seat(id, j, ballot), judges[j].secret, [2]));
    txs[`cover${j}`] = hash;
    step(3, `${judges[j].name}'s device takes ${judges[2].name} out of the sum`, hash);
  }
}

const totals = await clasp.totals(id);
const real = entries.map((_, e) => here.reduce((sum, j) => sum + scores[j][e], 0));
assert.deepEqual(totals, real, "the contract's totals aren't the sums of the scores");
const counted = await clasp.count(id);
assert.ok(counted.paid, "refused");
txs.count = counted.txHash;
step(4, `The contract added the sheets up: ${entries.map((e, i) => `${e.label} ${totals[i]}`).join(", ")}. The highest are paid\n   Receipt https://purse-lime.vercel.app/r/${counted.runId}`, counted.txHash);
const run = await purse.getRun(counted.runId);
const best = Math.max(...totals);
assert.equal(run.organizer, clasp.contractId);
assert.equal(run.entries[0].label, entries[totals.indexOf(best)].label);
assert.equal(run.totalUsdCents, promise);
const back = await clasp.giveBack(id);
txs.back = back.txHash;
assert.equal(run.receipts[0].paidStroops + back.stroops, stroops, "XLM went missing");
step(5, `The rest went back to the sponsor: ${formatXlm(back.stroops)} XLM. Every stroop is accounted for`, back.txHash);
if (process.argv.includes("--record")) {
  deployment.clasp[away ? "awayExample" : "juryExample"] = { lockId: Number(id), runId: Number(counted.runId), txs };
  writeDeployment(deployment);
}
process.exit(0);
