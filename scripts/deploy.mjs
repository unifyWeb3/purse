#!/usr/bin/env node
// Deploy contracts/purse to Stellar testnet, write deployments/testnet.json,
// regenerate @purse/client bindings and verify config through the facade.
// Testnet only. Never prints secrets.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import {
  CONTRACT_MANIFEST,
  DEFAULT_LIMITS,
  DEPLOYMENT_PATH,
  FRIENDBOT_URL,
  GENERATED_INDEX,
  NETWORK,
  NETWORK_PASSPHRASE,
  REDSTONE,
  REFLECTOR,
  RPC_URL,
  ROOT,
  WASM_PATH,
  XLM_SAC,
  generateBindings,
  loadClientModule,
  loadEnvIfPresent,
  readDeployment,
  runCli,
  sha256Hex,
  toJson,
  writeDeployment,
} from "./lib.mjs";

const argv = new Set(process.argv.slice(2));
const redeploy = argv.has("--redeploy");
const skipBuild = argv.has("--skip-build");

function newestSourceMtime() {
  let newest = 0;
  const consider = (p) => {
    if (!fs.existsSync(p)) return;
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const entry of fs.readdirSync(p)) consider(path.join(p, entry));
    } else if (st.mtimeMs > newest) {
      newest = st.mtimeMs;
    }
  };
  consider(path.join(ROOT, "contracts", "purse", "src"));
  consider(CONTRACT_MANIFEST);
  consider(path.join(ROOT, "contracts", "purse", "Cargo.lock"));
  return newest;
}

function ensureWasm() {
  if (!fs.existsSync(CONTRACT_MANIFEST)) {
    throw new Error(`Contract source not found at ${CONTRACT_MANIFEST}`);
  }
  const exists = fs.existsSync(WASM_PATH);
  const outdated = !exists || fs.statSync(WASM_PATH).mtimeMs < newestSourceMtime();
  if (outdated && !skipBuild) {
    console.log(`${exists ? "Rebuilding outdated" : "Building"} contract wasm: stellar contract build --manifest-path contracts/purse/Cargo.toml`);
    runCli("stellar", ["contract", "build", "--manifest-path", CONTRACT_MANIFEST], { inherit: true, timeoutMs: 600_000 });
  }
  if (!fs.existsSync(WASM_PATH)) {
    throw new Error(`Missing wasm at ${WASM_PATH}${skipBuild ? " (--skip-build was passed)" : ""}`);
  }
  return fs.readFileSync(WASM_PATH);
}

function parseDeployOutput(output) {
  const idLine = output.match(/Contract ID:\s*(C[A-Z2-7]{55})/);
  const known = new Set([REFLECTOR, REDSTONE, XLM_SAC]);
  const allIds = [...output.matchAll(/\b(C[A-Z2-7]{55})\b/g)].map((m) => m[1]).filter((id) => !known.has(id));
  const contractId = idLine?.[1] ?? allIds[0];
  const txLine = output.match(/Transaction Hash:\s*([0-9a-fA-F]{64})/i) ?? output.match(/Transaction Hash:\s*([0-9a-fA-F]+)/i);
  const allHashes = [...output.matchAll(/\b([0-9a-fA-F]{64})\b/g)].map((m) => m[1]);
  const txHash = txLine?.[1] ?? allHashes[allHashes.length - 1]; // last = deploy tx (first is wasm upload)
  if (!contractId) throw new Error(`Could not parse Contract ID from deploy output:\n${output}`);
  if (!txHash) throw new Error(`Could not parse Transaction Hash from deploy output:\n${output}`);
  // `stellar contract deploy` uploads the wasm first (one tx) and then creates the instance (a second tx).
  const distinct = [...new Set(allHashes.map((h) => h.toLowerCase()))];
  const wasmUploadTxHash = distinct.length > 1 ? distinct[0] : null;
  return { contractId, txHash: txHash.toLowerCase(), wasmUploadTxHash };
}

/** Demo organizer = the `purse-demo` CLI identity; must match DEMO_ORGANIZER_SECRET when that is set. */
function resolveDemoOrganizer(existing) {
  const fromCli = runCli("stellar", ["keys", "address", "purse-demo"]).stdout.trim();
  assert.match(fromCli, /^G[A-Z2-7]{55}$/, "purse-demo identity address is invalid");
  if (process.env.DEMO_ORGANIZER_SECRET) {
    const fromEnv = Keypair.fromSecret(process.env.DEMO_ORGANIZER_SECRET).publicKey();
    assert.equal(fromEnv, fromCli, "DEMO_ORGANIZER_SECRET does not match the purse-demo identity");
  }
  return fromCli || existing.demoOrganizer;
}

/** Fresh friendbot-funded personal wallet used for the 'fixed address' step. Only the public key is kept. */
async function createFundedWallet() {
  const keypair = Keypair.random();
  const res = await fetch(`${FRIENDBOT_URL}/?addr=${keypair.publicKey()}`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`friendbot funding failed: HTTP ${res.status}`);
  return keypair.publicKey();
}

async function verifyDeployment(deployment, admin) {
  const { PurseClient } = await loadClientModule();
  const client = new PurseClient({ contractId: deployment.contractId });
  const cfg = await client.getConfig();
  assert.equal(cfg.admin, admin, "config.admin mismatch");
  assert.ok(cfg.nextRunId >= BigInt(deployment.firstRunId ?? 1), "config.next_run_id is below this contract's first run number");
  assert.equal(cfg.reflector, REFLECTOR, "config.reflector mismatch");
  assert.equal(cfg.redstone, REDSTONE, "config.redstone mismatch");
  assert.equal(cfg.xlmSac, XLM_SAC, "config.xlmSac mismatch");
  assert.equal(cfg.reflectorMaxAge, DEFAULT_LIMITS.reflectorMaxAgeSec, "reflector_max_age mismatch");
  assert.equal(cfg.redstoneMaxAge, DEFAULT_LIMITS.redstoneMaxAgeSec, "redstone_max_age mismatch");
  assert.equal(cfg.maxDivergenceBps, DEFAULT_LIMITS.maxDivergenceBps, "max_divergence_bps mismatch");
  console.log("Verified deployed config:", toJson(cfg));
  return cfg;
}

/**
 * What the replaced contract leaves behind. Its runs keep their numbers, links and prizes,
 * so the app needs to know where they are.
 */
async function carryOver(existing) {
  if (!existing.contractId) return { firstRunId: 1, previousContracts: [], txs: {} };
  const { PurseClient } = await loadClientModule();
  const { nextRunId } = await new PurseClient({ contractId: existing.contractId }).getConfig();
  const { wasmUpload, ...txs } = existing.txs ?? {};
  return {
    // The next thousand, with room for runs still being made on the old contract.
    firstRunId: Math.ceil((Number(nextRunId) + 100) / 1000) * 1000 + 1,
    previousContracts: [
      {
        contractId: existing.contractId,
        wasmHash: existing.wasmHash,
        firstRunId: existing.firstRunId ?? 1,
        demoRunId: existing.demoRunId,
        refusalRunId: existing.refusalRunId,
        deployedAt: existing.deployedAt,
        deployTxHash: existing.deployTxHash,
        wasmUploadTxHash: wasmUpload ?? null,
      },
      ...(existing.previousContracts ?? []),
    ],
    txs,
  };
}

/**
 * Keep the contract and its code for 180 days from the start. Every write after this tops
 * them up, but the first 180 days of code cost about 50 XLM, so the deployer pays that.
 */
function keepFor180Days(contractId, wasmHash) {
  for (const target of [["--id", contractId], ["--wasm-hash", wasmHash]]) {
    const { stdout, stderr } = runCli(
      "stellar",
      ["contract", "extend", ...target, "--ledgers-to-extend", "3110000", "--durability", "persistent", "--network", NETWORK, "--source", "purse-admin"],
      { timeoutMs: 120_000 },
    );
    console.log(`Extended ${target.join(" ")}: ${`${stdout} ${stderr}`.replace(/\s+/g, " ").trim()}`);
  }
}

async function main() {
  loadEnvIfPresent();
  const existing = fs.existsSync(DEPLOYMENT_PATH) ? readDeployment() : {};
  const admin = runCli("stellar", ["keys", "address", "purse-admin"]).stdout.trim();
  assert.match(admin, /^G[A-Z2-7]{55}$/, "purse-admin identity address is invalid");

  const wasm = ensureWasm();
  const wasmHash = sha256Hex(wasm);
  console.log(`Wasm: ${path.relative(ROOT, WASM_PATH)} (${wasm.length} bytes, sha256 ${wasmHash})`);
  console.log(`Admin: ${admin}`);

  if (existing.contractId && !redeploy) {
    console.log(`Contract already deployed: ${existing.contractId} (pass --redeploy to deploy a new instance)`);
    if (existing.wasmHash && existing.wasmHash !== wasmHash) {
      console.log(`Note: local wasm hash ${wasmHash} differs from deployed wasmHash ${existing.wasmHash}; keeping existing deployment.`);
    }
    if (!fs.existsSync(GENERATED_INDEX)) generateBindings({ contractId: existing.contractId });
    await verifyDeployment(existing, admin);
    return;
  }

  const { firstRunId, previousContracts, txs } = await carryOver(existing);
  console.log(`Deploying to ${NETWORK} from purse-admin, first run number ${firstRunId}…`);
  const deployRes = runCli(
    "stellar",
    [
      "contract",
      "deploy",
      "--wasm",
      WASM_PATH,
      "--network",
      NETWORK,
      "--source",
      "purse-admin",
      "--",
      "--admin",
      admin,
      "--reflector",
      REFLECTOR,
      "--redstone",
      REDSTONE,
      "--xlm_sac",
      XLM_SAC,
      "--first_run_id",
      String(firstRunId),
    ],
    { timeoutMs: 300_000 },
  );
  const deployOutput = `${deployRes.stdout}\n${deployRes.stderr}`.trim();
  console.log(deployOutput);
  const { contractId, txHash: deployTxHash, wasmUploadTxHash } = parseDeployOutput(deployOutput);
  console.log(`Deployed contract: ${contractId}`);
  console.log(`Deploy tx: ${deployTxHash}`);

  const deployment = {
    network: NETWORK,
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcUrl: RPC_URL,
    horizonUrl: "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
    contractId,
    wasmHash,
    firstRunId,
    previousContracts,
    admin,
    reflector: REFLECTOR,
    redstone: REDSTONE,
    xlmSac: XLM_SAC,
    limits: { ...DEFAULT_LIMITS },
    contracts: { purse: contractId, reflector: REFLECTOR, redstone: REDSTONE, xlmSac: XLM_SAC },
    deployedAt: new Date().toISOString(),
    deployTxHash,
    demoRunId: null,
    refusalRunId: null,
    demoOrganizer: resolveDemoOrganizer(existing),
    sampleWinners: existing.sampleWinners ?? null,
    memoList: existing.memoList ?? null,
    refusalRun: null,
    txs: wasmUploadTxHash ? { ...txs, wasmUpload: wasmUploadTxHash } : txs,
  };
  if (deployment.sampleWinners && !deployment.sampleWinners.walletC) {
    deployment.sampleWinners.walletC = await createFundedWallet();
    console.log(`Funded fixed-address wallet via friendbot: ${deployment.sampleWinners.walletC}`);
  }
  if (!deployment.demoOrganizer || !deployment.sampleWinners || !deployment.memoList) {
    throw new Error(
      "deployments/testnet.json is missing demoOrganizer/sampleWinners/memoList public account fields; restore them before deploying",
    );
  }
  writeDeployment(deployment);
  keepFor180Days(contractId, wasmHash);

  // Generate typed bindings for the freshly deployed contract, then verify via the facade.
  generateBindings({ contractId });
  await verifyDeployment(deployment, admin);
  console.log(`Wrote ${path.relative(ROOT, DEPLOYMENT_PATH)}`);
}

main().catch((err) => {
  console.error(err?.stack || (typeof err === "object" ? JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : String(err)));
  process.exit(1);
});
