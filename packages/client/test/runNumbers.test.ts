import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Networks, scValToNative, SorobanDataBuilder, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { deployment } from "../src/index";
import { allowNextRunNumbers } from "../src/runNumbers";

// The real save of run 1001. On testnet (27 Dec 2026) saves changed this way went through after one, two and
// three other saves had taken their number, also with 40 winners in each, and left the other runs as they were.
const text = readFileSync(new URL("./fixtures/create-run-1001.xdr", import.meta.url), "utf8").trim();
const envelope = TransactionBuilder.fromXDR(text, Networks.TESTNET).toEnvelope();
function simulated(): SorobanDataBuilder {
  if (envelope.type !== "envelopeTypeTx" || envelope.v1.tx.ext.type !== "sorobanData") throw new Error("fixture");
  return new SorobanDataBuilder(envelope.v1.tx.ext.sorobanData);
}
const numbers = (keys: xdr.LedgerKey[]) =>
  keys.flatMap((k) => (k.type === "contractData" && k.contractData.key.type === "scvVec" ? [(scValToNative(k.contractData.key) as unknown[])[1]] : []));

test("a save may also use the next three run numbers, with room and fee for the runs that took the ones before", () => {
  const data = simulated();
  const before = data.build();
  allowNextRunNumbers(data, deployment.contractId);
  const after = data.build();
  assert.deepEqual(numbers(data.getReadWrite()), [1001n, 1002n, 1003n, 1004n]);
  assert.equal(after.resources.writeBytes - before.resources.writeBytes, 65_536);
  assert.ok(after.resources.instructions > before.resources.instructions);
  assert.equal(BigInt(after.resourceFee.toString()) - BigInt(before.resourceFee.toString()), 1_000_000n);
  assert.deepEqual(data.getReadOnly().length, before.resources.footprint.readOnly.length);
});

test("never asks for more than the network's limit, and never for less than the save itself needs", () => {
  const large = simulated().setResources(1, 0, 120_000);
  allowNextRunNumbers(large, deployment.contractId);
  assert.equal(large.build().resources.writeBytes, 132_096);
  const huge = simulated().setResources(1, 0, 140_000);
  allowNextRunNumbers(huge, deployment.contractId);
  assert.equal(huge.build().resources.writeBytes, 140_000);
});

test("leaves a call that saves no run alone", () => {
  const other = simulated().setFootprint([], []);
  const before = other.build().toXdr("base64");
  allowNextRunNumbers(other, deployment.contractId);
  assert.equal(other.build().toXdr("base64"), before);
});
