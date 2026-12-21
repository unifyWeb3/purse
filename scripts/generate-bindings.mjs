#!/usr/bin/env node
// Regenerate packages/client/src/generated from the deployed contract ID in
// deployments/testnet.json (or from the local wasm with `--wasm`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEPLOYMENT_PATH, WASM_PATH, generateBindings } from "./lib.mjs";

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = process.argv.slice(2);
  const wasmIdx = args.indexOf("--wasm");
  const idIdx = args.indexOf("--contract-id");
  if (wasmIdx !== -1) {
    const wasm = args[wasmIdx + 1] ?? WASM_PATH;
    if (!fs.existsSync(wasm)) throw new Error(`wasm not found: ${wasm}`);
    generateBindings({ wasm: path.resolve(wasm) });
  } else if (idIdx !== -1) {
    const contractId = args[idIdx + 1];
    if (!contractId) throw new Error("--contract-id needs a value");
    generateBindings({ contractId });
  } else {
    if (!fs.existsSync(DEPLOYMENT_PATH)) throw new Error(`missing ${DEPLOYMENT_PATH}`);
    const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
    if (!deployment.contractId) throw new Error("deployments/testnet.json has no contractId yet; run deploy first or pass --wasm");
    generateBindings({ contractId: deployment.contractId });
  }
}
