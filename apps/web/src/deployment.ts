import rawDeployment from "../../../deployments/testnet.json";

export interface LockExample {
  lockId: number;
  runId: number;
  txs: Record<string, string>;
}

/**
 * Shape of `deployments/testnet.json`. This is the single
 * source for the contract ID, network, oracle IDs, demo run IDs and sample
 * winners — never hardcode any of those in the app.
 */
export interface PurseDeployment {
  network: string;
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  friendbotUrl?: string;
  contractId: string | null;
  /** Runs from this number on belong to `contractId`; lower ones to a previous contract. */
  firstRunId?: number;
  previousContracts?: Array<{ contractId: string; wasmHash: string; firstRunId: number; demoRunId?: number; refusalRunId?: number }>;
  wasmHash: string | null;
  admin: string | null;
  reflector: string;
  redstone: string;
  xlmSac: string;
  limits: {
    reflectorMaxAgeSec: number;
    redstoneMaxAgeSec: number;
    maxDivergenceBps: number;
  };
  contracts?: Record<string, string | null>;
  deployedAt?: string | null;
  deployTxHash?: string | null;
  demoRunId: number | null;
  refusalRunId: number | null;
  demoOrganizer?: string | null;
  sampleWinners?: {
    walletA: string;
    walletB: string;
    /** A funded wallet used to demonstrate fixing a blocked winner's address. */
    walletC?: string;
    muxed: string;
    exchangeBlocked: string;
  };
  memoList?: {
    source: string;
    tag: string;
    url: string;
    snapshotDate: string;
    count: number;
  };
  /** The contract that keeps prize money locked until the judges have decided (contracts/clasp). */
  clasp: {
    contractId: string;
    wasmHash: string;
    firstLockId: number;
    deployTxHash: string;
    wasmUploadTxHash: string;
    /** Paid to a list the judges signed. */
    example?: LockExample;
    /** Paid to the highest totals of a judging in secret, and one where a judge never scored. */
    juryExample?: LockExample;
    awayExample?: LockExample;
    /** A lock for trying to forge a sheet. This judge's secret is public on purpose, and no real score was ever sealed with it. */
    exhibit?: { lockId: number; judge: number; secretHex: string };
  };
  /** An ordinary payment at an old rate, made on purpose for the rate page. */
  rateExample?: { tx: string; usd: string; what: string };
  /** Optional deployment-supplied transaction hashes; shape is read tolerantly. */
  txs?: Record<string, unknown> | unknown[];
  [key: string]: unknown;
}

export const deployment = rawDeployment as unknown as PurseDeployment;

/** Non-null, valid-looking contract ID, or null when the contract is not deployed yet. */
export function deployedContractId(): string | null {
  const id = deployment.contractId;
  return typeof id === "string" && /^C[A-Z2-7]{55}$/.test(id) ? id : null;
}

export function isDeploymentReady(): boolean {
  return deployedContractId() !== null;
}

export function deploymentRunId(value: number | null | undefined): bigint | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
  return BigInt(value);
}

export function demoRunId(): bigint | null {
  return deploymentRunId(deployment.demoRunId);
}

export function refusalRunId(): bigint | null {
  return deploymentRunId(deployment.refusalRunId);
}

/** Deliberate refusals recorded as examples, on this contract and earlier ones. */
export function isRefusalExample(runId: bigint): boolean {
  return [deployment, ...(deployment.previousContracts ?? [])].some((d) => d.refusalRunId != null && BigInt(d.refusalRunId) === runId);
}

/** Runs whose transactions are recorded in the deployment file: public evidence, not to be changed. */
export function isRecordedRun(runId: bigint): boolean {
  return deployment.txs !== undefined && !Array.isArray(deployment.txs) && String(runId) in deployment.txs;
}

export function demoOrganizer(): string | null {
  return typeof deployment.demoOrganizer === "string" && deployment.demoOrganizer.length > 0
    ? deployment.demoOrganizer
    : null;
}

export function memoSnapshotDate(): string {
  return deployment.memoList?.snapshotDate ?? "2026-12-21";
}

export function memoDirectoryUrl(): string {
  return deployment.memoList?.url ?? "https://stellar.expert/explorer/directory?tag[]=memo-required";
}
