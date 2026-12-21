import rawDeployment from "../../../deployments/testnet.json";

/**
 * Shape of `deployments/testnet.json` (contract-api.md §4). This is the single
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
