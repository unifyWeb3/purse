#!/usr/bin/env node
// Deploy contracts/clasp to Stellar testnet and write it to deployments/testnet.json. A contract that replaces
// another numbers its locks above it: FIRST_LOCK=201 npm run deploy-clasp. Signs with the purse-admin
// identity of the Stellar CLI, which has no role in the contract afterwards: Clasp has no admin.
import fs from "node:fs";
import path from "node:path";
import { NETWORK, readDeployment, ROOT, runCli, sha256Hex, writeDeployment } from "./lib.mjs";

const manifest = path.join(ROOT, "contracts/clasp/Cargo.toml");
runCli("stellar", ["contract", "build", "--manifest-path", manifest], { timeoutMs: 600_000 });
const wasm = path.join(ROOT, "contracts/clasp/target/wasm32v1-none/release/clasp.wasm");
const wasmHash = sha256Hex(fs.readFileSync(wasm));
const deployment = readDeployment();
if (deployment.clasp?.wasmHash === wasmHash) {
  console.log(`Already deployed: ${deployment.clasp.contractId}`);
  process.exit(0);
}
const old = deployment.clasp;
const firstLockId = Number(process.env.FIRST_LOCK ?? 1);
if (old && firstLockId <= Number(old.firstLockId ?? 1)) throw new Error("Set FIRST_LOCK above every lock of the contract this one replaces");
const out = runCli("stellar", ["contract", "deploy", "--wasm", wasm, "--network", NETWORK, "--source", "purse-admin", "--", "--purse", deployment.contractId, "--xlm", deployment.xlmSac, "--first", String(firstLockId)], { timeoutMs: 180_000 });
const contractId = out.stdout.trim().split("\n").at(-1);
const hashes = [...new Set(`${out.stderr}`.match(/\b[0-9a-f]{64}\b/g) ?? [])].filter((h) => h !== wasmHash);
// Code starts with about 7 days. Every write adds up to a week after this.
runCli("stellar", ["contract", "extend", "--wasm-hash", wasmHash, "--ledgers-to-extend", "3110000", "--durability", "persistent", "--network", NETWORK, "--source", "purse-admin"], { timeoutMs: 120_000 });
const previous = old ? [{ contractId: old.contractId, wasmHash: old.wasmHash, firstLockId: old.firstLockId ?? 1, replacedAt: new Date().toISOString() }, ...(old.previous ?? [])] : [];
deployment.clasp = { contractId, wasmHash, firstLockId, deployedAt: new Date().toISOString(), wasmUploadTxHash: hashes.at(0) ?? null, deployTxHash: hashes.at(-1) ?? null, previous };
writeDeployment(deployment);
console.log(`Clasp ${contractId}, code ${wasmHash}`);
