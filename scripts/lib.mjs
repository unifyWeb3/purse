import net from "node:net";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Node gives each connection attempt 250 ms by default, which fails at random on slow or
// distant networks (measured: 10 of 40 calls from Lagos, 0 of 40 with this setting).
net.setDefaultAutoSelectFamilyAttemptTimeout(2_000);

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "testnet.json");
export const CONTRACT_MANIFEST = path.join(ROOT, "contracts", "purse", "Cargo.toml");
export const WASM_PATH = path.join(ROOT, "contracts", "purse", "target", "wasm32v1-none", "release", "purse.wasm");
export const GENERATED_DIR = path.join(ROOT, "packages", "client", "src", "generated");
export const GENERATED_INDEX = path.join(GENERATED_DIR, "index.ts");
export const ENV_PATH = path.join(ROOT, ".env");

export const NETWORK = "testnet";
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";

export const REFLECTOR = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
export const REDSTONE = "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3";
export const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const DEFAULT_LIMITS = { reflectorMaxAgeSec: 900, redstoneMaxAgeSec: 21600, maxDivergenceBps: 200 };

export function loadEnvIfPresent() {
  try {
    process.loadEnvFile(ENV_PATH);
  } catch (err) {
    if (err && err.code !== "ENOENT") throw err;
  }
}

export function readDeployment() {
  return JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
}

export function writeDeployment(deployment) {
  fs.mkdirSync(path.dirname(DEPLOYMENT_PATH), { recursive: true });
  fs.writeFileSync(DEPLOYMENT_PATH, JSON.stringify(deployment, null, 2) + "\n");
}

export function jsonReplacer(_key, value) {
  return typeof value === "bigint" ? value.toString() : value;
}

export function toJson(value) {
  return JSON.stringify(value, jsonReplacer, 2);
}

export function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function runCli(command, args, options = {}) {
  const res = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    timeout: options.timeoutMs ?? 180_000,
    maxBuffer: 20 * 1024 * 1024,
    stdio: options.inherit ? "inherit" : ["ignore", "pipe", "pipe"],
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    const out = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
    throw new Error(`${command} ${args[0] ?? ""} ${args[1] ?? ""} failed (exit ${res.status})${out ? `:\n${out.slice(-3000)}` : ""}`);
  }
  return { stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

export function registerTsx() {
  // Lazy import so scripts that never load the TS facade don't pay for tsx.
  return import("tsx/esm/api").then(({ register }) => {
    register();
  });
}

let tsxRegistered = false;
export async function loadClientModule() {
  if (!tsxRegistered) {
    await registerTsx();
    tsxRegistered = true;
  }
  return import("@purse/client");
}

/** Test XLM from the faucet for a new account, through the app's own code, which asks again when a request is dropped. */
export async function fundWallet(address) {
  await loadClientModule();
  const { fundWithTestXlm } = await import("../apps/web/src/lib/friendbot.ts");
  if (!(await fundWithTestXlm(address))) throw new Error("The testnet faucet didn't answer. Nothing was made or paid. Try again in a minute.");
}

export function keypairSigner(Keypair, TransactionBuilder, networkPassphrase) {
  return async (xdr, opts) => {
    const passphrase = opts?.networkPassphrase ?? networkPassphrase;
    const tx = TransactionBuilder.fromXDR(xdr, passphrase);
    tx.sign(Keypair);
    return { signedTxXdr: tx.toXDR() };
  };
}

export function explorerTxUrl(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

export function explorerContractUrl(contractId) {
  return `https://stellar.expert/explorer/testnet/contract/${contractId}`;
}

export function explorerAccountUrl(address) {
  return `https://stellar.expert/explorer/testnet/account/${address}`;
}

export async function rpcGetTransaction(hash) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`RPC getTransaction HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC getTransaction error: ${JSON.stringify(json.error)}`);
  return json.result;
}

/**
 * Did this transaction succeed? RPC first; it only keeps about 7 days, so older
 * hashes fall back to Horizon, which keeps the full testnet history.
 */
export async function transactionStatus(hash) {
  const rpc = await rpcGetTransaction(hash).catch(() => null);
  if (rpc && rpc.status !== "NOT_FOUND") return { status: rpc.status, source: "RPC" };
  const res = await fetch(`${HORIZON_URL}/transactions/${hash}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) return { status: "NOT_FOUND", source: "RPC and Horizon" };
  if (!res.ok) throw new Error(`Horizon transaction ${hash}: HTTP ${res.status}`);
  return { status: (await res.json()).successful ? "SUCCESS" : "FAILED", source: "Horizon" };
}

async function horizonAccount(address) {
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon account ${address}: HTTP ${res.status}`);
  return res.json();
}

export async function horizonNativeBalance(address) {
  const acc = await horizonAccount(address);
  if (!acc) return null;
  const native = acc.balances?.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

/** Generates TypeScript bindings via `stellar contract bindings typescript` into packages/client/src/generated. */
export function generateBindings({ contractId, wasm, quiet = false } = {}) {
  if (!contractId && !wasm) throw new Error("generateBindings requires contractId or wasm");
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "purse-b-"));
  const tmpDir = path.join(tmpRoot, "purse-bindings");
  try {
    const args = contractId
      ? ["contract", "bindings", "typescript", "--contract-id", contractId, "--network", "testnet", "--output-dir", tmpDir, "--overwrite"]
      : ["contract", "bindings", "typescript", "--wasm", wasm, "--output-dir", tmpDir, "--overwrite"];
    const res = runCli("stellar", args, { timeoutMs: 120_000 });
    const srcPath = path.join(tmpDir, "src", "index.ts");
    if (!fs.existsSync(srcPath)) throw new Error(`bindings generator produced no src/index.ts in ${tmpDir}`);
    const code = fs.readFileSync(srcPath, "utf8");
    fs.mkdirSync(GENERATED_DIR, { recursive: true });
    fs.writeFileSync(GENERATED_INDEX, code);
    const note = `# Generated Soroban bindings\n\n` +
      `\`index.ts\` is generated by \`stellar contract bindings typescript\` (Stellar CLI 30.0.1). Do not edit it by hand.\n\n` +
      `- Source: ${contractId ? `deployed contract \`${contractId}\` on ${NETWORK}` : `wasm \`${wasm}\``}\n` +
      `- Regenerate: \`npm run bindings\` (after deploy) or \`node scripts/generate-bindings.mjs\`\n` +
      `- Wrapped by the hand-written facade in \`../index.ts\`; consumption code should use that facade.\n`;
    fs.writeFileSync(path.join(GENERATED_DIR, "README.md"), note);
    fs.writeFileSync(
      path.join(GENERATED_DIR, "generation.json"),
      JSON.stringify(
        {
          generator: "stellar contract bindings typescript",
          cliVersion: "30.0.1",
          generatedAt: new Date().toISOString(),
          network: NETWORK,
          contractId: contractId ?? null,
          wasm: wasm ?? null,
          bytes: Buffer.byteLength(code),
          sha256: sha256Hex(Buffer.from(code)),
        },
        null,
        2,
      ) + "\n",
    );
    if (!quiet) {
      const extra = (res.stdout + res.stderr).split("\n").filter((l) => l.includes("Generated") || l.includes("Embedding")).join(" ");
      console.log(`Generated bindings${contractId ? ` for ${contractId}` : ""} -> packages/client/src/generated/index.ts (${Buffer.byteLength(code)} bytes)${extra ? ` [${extra.trim()}]` : ""}`);
    }
    return code;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}
