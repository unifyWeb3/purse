import deploymentJson from "../../../deployments/testnet.json";

/** A Purse contract and the run numbers it holds. Numbers are never reused by a later contract. */
export interface PurseContract {
  contractId: string;
  wasmHash: string;
  firstRunId: number;
}

interface Deployment {
  contractId: string | null;
  wasmHash: string | null;
  firstRunId?: number;
  previousContracts?: PurseContract[];
}

const deployment = deploymentJson as unknown as Deployment;

/** Every Purse contract, newest first. */
export const purseContracts: readonly PurseContract[] = [
  ...(deployment.contractId ? [{ contractId: deployment.contractId, wasmHash: deployment.wasmHash ?? "", firstRunId: deployment.firstRunId ?? 1 }] : []),
  ...(deployment.previousContracts ?? []),
].sort((a, b) => b.firstRunId - a.firstRunId);

/**
 * The contract that holds a run. A new contract starts numbering above every run of the
 * one before it, so `/r/4` means the same run for as long as testnet keeps it.
 */
export function contractForRun(runId: bigint | number | string, contracts: readonly PurseContract[] = purseContracts): PurseContract {
  const id = BigInt(runId);
  const found = contracts.find((c) => id >= BigInt(c.firstRunId)) ?? contracts.at(-1);
  if (!found) throw new Error("No Purse contract is deployed");
  return found;
}
