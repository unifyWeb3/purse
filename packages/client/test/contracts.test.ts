import assert from "node:assert/strict";
import test from "node:test";
import deployment from "../../../deployments/testnet.json";
import { PurseClient, contractForRun, purseContracts, type PurseContract } from "../src/index";

const contracts: PurseContract[] = [
  { contractId: "NEWEST", wasmHash: "", firstRunId: 2001 },
  { contractId: "MIDDLE", wasmHash: "", firstRunId: 1001 },
  { contractId: "FIRST", wasmHash: "", firstRunId: 1 },
];

test("a run number always leads to the contract that created it", () => {
  const at = (id: bigint | number | string) => contractForRun(id, contracts).contractId;
  assert.deepEqual([1, 4n, "1000"].map(at), ["FIRST", "FIRST", "FIRST"]);
  assert.deepEqual([1001, 2000n].map(at), ["MIDDLE", "MIDDLE"]);
  assert.deepEqual([2001, 9_999_999n].map(at), ["NEWEST", "NEWEST"]);
  // Not a run on any contract: ask the oldest one, which says it doesn't exist.
  assert.equal(at(0), "FIRST");
});

test("the deployment lists its contracts newest first, without overlapping run numbers", () => {
  assert.equal(purseContracts[0]?.contractId, deployment.contractId);
  const firsts = purseContracts.map((c) => c.firstRunId);
  assert.deepEqual(firsts, [...new Set(firsts)].sort((a, b) => b - a));
  assert.equal(firsts.at(-1), 1);
});

test("every call about a run goes to the contract that holds it", () => {
  type Routing = { contractFor(runId?: bigint): string };
  const app = new PurseClient() as unknown as Routing;
  assert.equal(app.contractFor(), deployment.contractId, "new runs go to the current contract");
  for (const c of purseContracts) assert.equal(app.contractFor(BigInt(c.firstRunId)), c.contractId);

  // A client pointed at someone else's contract must never be sent to ours.
  const other = new PurseClient({ contractId: deployment.xlmSac }) as unknown as Routing;
  assert.equal(other.contractFor(1n), deployment.xlmSac);
});
