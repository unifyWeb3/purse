import { PurseClient, type SignTransaction } from "@purse/client";
import { demoOrganizer, demoRunId, deployedContractId, deployment } from "../deployment";

export class DeploymentUnavailableError extends Error {
  constructor() {
    super("Purse isn't live on testnet yet.");
    this.name = "DeploymentUnavailableError";
  }
}

let cachedClient: PurseClient | null = null;
let cachedContractId: string | null = null;

function baseOptions() {
  const contractId = deployedContractId();
  if (!contractId) throw new DeploymentUnavailableError();
  return {
    contractId,
    rpcUrl: deployment.rpcUrl,
    networkPassphrase: deployment.networkPassphrase,
    horizonUrl: deployment.horizonUrl,
  };
}

/** Read-only facade client for the deployed testnet contract. */
export function getPurseClient(): PurseClient {
  const contractId = deployedContractId();
  if (!contractId) throw new DeploymentUnavailableError();
  if (!cachedClient || cachedContractId !== contractId) {
    cachedClient = new PurseClient(baseOptions());
    cachedContractId = contractId;
  }
  return cachedClient;
}

/** Facade client that signs with the organizer's wallet. */
export function createSignedPurseClient(signTransaction: SignTransaction): PurseClient {
  return new PurseClient({ ...baseOptions(), signTransaction });
}

export function isDeploymentUnavailable(error: unknown): boolean {
  return error instanceof DeploymentUnavailableError || (error instanceof Error && error.name === "DeploymentUnavailableError");
}

export function friendlyLoadError(error: unknown, fallback: string): string {
  if (isDeploymentUnavailable(error)) return "Purse isn't live on testnet yet.";
  return fallback;
}

const U64_MAX = 0xffff_ffff_ffff_ffffn;

/** Parse a run id path segment as a non-negative 64-bit integer. */
export function parseRunIdParam(value: string | undefined): bigint | null {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value)) return null;
  try {
    const id = BigInt(value);
    return id >= 0n && id <= U64_MAX ? id : null;
  } catch {
    return null;
  }
}

/** Parse an entry index path segment as a non-negative 32-bit integer. */
export function parseEntryIndexParam(value: string | undefined): number | null {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return null;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > 0xffff_ffff) return null;
  return n;
}

export interface RunOrigin {
  isDemo: boolean;
  label: string;
}

/** Label a run truthfully as the demo run or an own run, always noting testnet. */
export function runOrigin(run: { id: bigint; organizer: string }): RunOrigin {
  const org = demoOrganizer();
  const seeded = demoRunId();
  const isDemo = (org !== null && run.organizer === org) || (seeded !== null && run.id === seeded);
  return { isDemo, label: isDemo ? "Demo run · testnet" : `Run #${run.id.toString()} · testnet` };
}
