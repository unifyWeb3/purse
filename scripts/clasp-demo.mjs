#!/usr/bin/env node
// Clasp without a browser: a sponsor locks prize money, two of three judges sign the winners, and the lock pays them.
// The judges' passkeys are made here and thrown away. Testnet only, no key needed.  npm run lock-demo
// With --leave-open it stops before paying and prints the link, for a person or an agent to press Pay.
// With --record the lock becomes the recorded example in deployments/testnet.json.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { explorerTxUrl, fundWallet, keypairSigner, loadClientModule, readDeployment, writeDeployment } from "./lib.mjs";

/** A passkey as a browser would use it, in software: same bytes, same rules, no fingerprint. */
export function softPasskey() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const keyHex = publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("hex");
  return {
    keyHex,
    approve(challenge, rawSignature) {
      const clientData = Buffer.from(`{"type":"webauthn.get","challenge":"${Buffer.from(challenge).toString("base64url")}","origin":"https://purse-lime.vercel.app","crossOrigin":false}`);
      const authenticatorData = Buffer.concat([createHash("sha256").update("purse-lime.vercel.app").digest(), Buffer.from([0x05, 0, 0, 0, 1])]);
      const der = sign("sha256", Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]), privateKey);
      return { authenticatorData, clientData, signature: rawSignature(der) };
    },
  };
}

async function main() {
  const { PurseClient } = await loadClientModule();
  const { ClaspClient, rawSignature } = await import("../packages/client/src/clasp.ts");
  const { formatXlm } = await import("../apps/web/src/lib/format.ts");
  const deployment = readDeployment();
  const sponsor = Keypair.random();
  console.log("No key needed: the testnet faucet is funding a new sponsor.");
  await fundWallet(sponsor.publicKey());
  const clasp = new ClaspClient({ publicKey: sponsor.publicKey(), signTransaction: keypairSigner(sponsor, TransactionBuilder, deployment.networkPassphrase), resendRejected: true });
  const purse = new PurseClient();

  const { walletA, walletB } = deployment.sampleWinners;
  const size = Number(process.env.WINNERS ?? 3);
  const txs = {};
  const winners = Array.from({ length: size }, (_, i) => ({ label: ["Ada O.", "Zainab K.", "Tomi A."][i] ?? `Winner ${i + 1}`, usdCents: 1_000n, destination: { kind: "wallet", address: i % 2 ? walletB : walletA } }));
  const promisedCents = 1_000n * BigInt(size);
  const rate = await purse.getRate();
  assert.equal(rate.status, "fresh", "Purse trusts no price right now");
  const stroops = (((promisedCents * 10n ** 19n) / rate.proof.medianPrice) * 11n) / 10n;

  const judges = ["Ife", "Bayo", "Kemi"].map((name) => ({ name, ...softPasskey() }));
  const { id, txHash } = await clasp.lock({ sponsor: sponsor.publicKey(), name: "Locked before the judging, an example", promisedCents, judges, needed: 2, decideBy: Math.floor(Date.now() / 1000) + 7 * 86_400, stroops });
  txs.lock = txHash;
  console.log(`\n1. Lock ${id}: ${formatXlm(stroops)} XLM for $${promisedCents / 100n} of prizes, before anyone has won\n   ${explorerTxUrl(txHash)}`);

  const listHex = clasp.listHash(id, winners);
  assert.equal(listHex, (await clasp.ready(id, winners)).listHex, "our name for the list is not the contract's");
  for (const judge of [0, 2]) {
    const assertion = judges[judge].approve(clasp.challenge(id, judge, listHex, 1), rawSignature);
    const signed = await clasp.sign({ id, judge, listHex, turn: 1, assertion });
    txs[`sign${judge}`] = signed.txHash;
    console.log(`2. ${judges[judge].name} signed the winners\n   ${explorerTxUrl(signed.txHash)}`);
    if (judge === 0) assert.equal(await clasp.wouldOpen(id, winners), false, "one judge was enough");
  }

  const swapped = winners.map((w, i) => (i === 0 ? { ...w, destination: { kind: "wallet", address: sponsor.publicKey() } } : w));
  assert.equal(await clasp.wouldOpen(id, swapped), false, "a swapped winner was paid");
  console.log("3. The same list with one winner swapped for the sponsor: the contract refuses");

  if (process.argv.includes("--leave-open")) {
    const { lockPath } = await import("../apps/web/src/lib/lockList.ts");
    const site = process.env.PUBLIC_APP_URL ?? "https://purse-lime.vercel.app";
    console.log(`4. Not paid yet. Anyone can press Pay, a person or an agent with pay_lock at ${site}/api/mcp:\n   ${site}${lockPath(id, winners)}\n   One winner swapped for the sponsor, which nobody can make it pay:\n   ${site}${lockPath(id, swapped)}`);
    return;
  }

  const opened = await clasp.open(id, winners);
  assert.ok(opened.paid, "refused");
  txs.open = opened.txHash;
  console.log(`4. The signed list: paid\n   ${explorerTxUrl(opened.txHash)}\n   Receipt https://purse-lime.vercel.app/r/${opened.runId}`);
  const lock = await clasp.getLock(id);
  const run = await purse.getRun(opened.runId);
  assert.equal(run.organizer, clasp.contractId);
  assert.equal(lock.state.kind, "paid");
  const back = await clasp.giveBack(id);
  assert.equal(run.receipts[0].paidStroops + back.stroops, stroops, "XLM went missing");
  txs.back = back.txHash;
  if (process.argv.includes("--record")) {
    deployment.clasp.example = { lockId: Number(id), runId: Number(opened.runId), txs };
    writeDeployment(deployment);
  }
  console.log(`5. The rest went back to the sponsor: ${formatXlm(back.stroops)} XLM. Every stroop is accounted for.`);
}

// Other scripts only borrow the passkey above.
if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
