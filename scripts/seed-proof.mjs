#!/usr/bin/env node
// The run behind the /proof page: one prize paid, one held for a claim link, one not paid yet.
//
// Its organizer, the claim link's key and the wallet the claim was signed for are made here and
// thrown away, so nobody can change the run afterwards. What is kept is public: the run's number and
// one signature that pays the held prize to that one wallet and to no other. Testnet only.
import { randomBytes } from "node:crypto";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { FRIENDBOT_URL, keypairSigner, loadClientModule, readDeployment, writeDeployment } from "./lib.mjs";

const NAME = "Proof page: try to cheat this run";
const CLAIM_DAYS = 170; // the contract keeps a run for 180 days after its last change
const [PAID, HELD, OPEN] = [0, 1, 2];

async function fund(address) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${FRIENDBOT_URL}/?addr=${address}`).catch(() => null);
    if (res?.ok) return;
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`The faucet didn't fund ${address}`);
}

const deployment = readDeployment();
if (deployment.proofRun && !process.argv.includes("--again")) {
  console.log(`Run ${deployment.proofRun.runId} is already recorded. Use --again to make another.`);
  process.exit(0);
}
const { PurseClient } = await loadClientModule();
const { buildClaimMessage, bytesToHex } = await import("../packages/client/src/encoding.ts");

const organizer = Keypair.random();
const claimKey = Keypair.fromRawEd25519Seed(randomBytes(32));
const intended = Keypair.random().publicKey();
await fund(organizer.publicKey());
await fund(intended);

const client = new PurseClient({ signTransaction: keypairSigner(organizer, TransactionBuilder, deployment.networkPassphrase), resendRejected: true });
const wallet = (address) => ({ kind: "wallet", address });
const { runId, txHash: createTxHash } = await client.createRun({
  organizer: organizer.publicKey(),
  name: NAME,
  entries: [
    { label: "Already paid", usdCents: 100n, destination: wallet(deployment.sampleWinners.walletA) },
    { label: "Waiting for its winner", usdCents: 100n, destination: { kind: "claim", pubkeyHex: bytesToHex(claimKey.rawPublicKey()) }, deadline: Math.floor(Date.now() / 1000) + CLAIM_DAYS * 86_400 },
    { label: "Not paid yet", usdCents: 100n, destination: wallet(deployment.sampleWinners.walletB) },
  ],
});
console.log(`run ${runId} created: ${createTxHash}`);
const { outcome, txHash: payTxHash } = await client.payRun({ organizer: organizer.publicKey(), runId, entryIndices: [PAID, HELD] });
if (outcome.status !== "paid") throw new Error("The contract refused the payment; the prices are outside the limits. Try again later.");
console.log(`paid: ${payTxHash}`);

deployment.proofRun = {
  runId: Number(runId),
  name: NAME,
  organizer: organizer.publicKey(),
  paidEntry: PAID,
  heldEntry: HELD,
  openEntry: OPEN,
  // The only wallet the signature below is good for. Its key no longer exists.
  intended,
  signature: bytesToHex(claimKey.sign(Buffer.from(buildClaimMessage(runId, HELD, intended)))),
  createTxHash,
  payTxHash,
  recordedAt: new Date().toISOString(),
};
deployment.txs[String(runId)] = { create: createTxHash, pay: payTxHash };
writeDeployment(deployment);
console.log("recorded in deployments/testnet.json");
