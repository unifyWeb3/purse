import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Address, FeeBumpTransaction, Keypair, Networks, nativeToScVal, Operation, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import { AmountMovedError, FeeTooHighError, UnexpectedAuthorizationError, assertExpectedAuthorization } from "../src/authorization";
import { deployment } from "../src/index";

// Real envelopes of run 1001 from testnet: transactions eced572a… (pay, 864.7871075 XLM) and 43c706bb… (create).
const envelope = (name: string) => readFileSync(new URL(`./fixtures/${name}.xdr`, import.meta.url), "utf8").trim();
const pay = envelope("pay-run-1001");
const create = envelope("create-run-1001");
const PAID = 8_647_871_075n;

const parse = (text: string) => TransactionBuilder.fromXDR(text, Networks.TESTNET) as Transaction;
const expected = {
  contractId: deployment.contractId,
  organizer: parse(pay).source,
  xlmSac: deployment.xlmSac,
  networkPassphrase: Networks.TESTNET,
};
const refusal = (text: string, over = {}) => () => assertExpectedAuthorization(text, { ...expected, ...over });

/** The same payment, with what it asks the signer to approve changed. */
function altered(change: (root: xdr.SorobanAuthorizedInvocation) => xdr.SorobanAuthorizedInvocation[]): string {
  const tx = parse(pay);
  const op = tx.operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
  const auth = change(op.auth![0].rootInvocation).map((rootInvocation) => new xdr.SorobanAuthorizationEntry({ credentials: op.auth![0].credentials, rootInvocation }));
  return TransactionBuilder.cloneFrom(tx).clearOperations().addOperation(Operation.invokeHostFunction({ func: op.func, auth })).build().toXDR();
}

function transferCall(contract: string, name: string, from: string, to: string, stroops: bigint): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: name,
        args: [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(stroops, { type: "i128" })],
      }),
    ),
    subInvocations: [],
  });
}
const withChildren = (root: xdr.SorobanAuthorizedInvocation, subInvocations: xdr.SorobanAuthorizedInvocation[]) => new xdr.SorobanAuthorizedInvocation({ function: root.function, subInvocations });

test("real create and pay transactions are what the organizer expects to sign", () => {
  refusal(create)();
  refusal(pay)();
  refusal(pay, { maxStroops: PAID })();
});

test("a transfer slipped in by a price contract is never signed", () => {
  const thief = Keypair.random().publicKey();
  const steal = transferCall(expected.xlmSac, "transfer", expected.organizer, thief, 500_000_000_000n);
  assert.throws(refusal(altered((root) => [withChildren(root, [...root.subInvocations, steal])])), UnexpectedAuthorizationError);
  assert.throws(refusal(altered((root) => [withChildren(root, [steal])])), UnexpectedAuthorizationError);
  assert.throws(refusal(altered((root) => [withChildren(root, [withChildren(root.subInvocations[0], [steal])])])), UnexpectedAuthorizationError);
  assert.throws(refusal(altered((root) => [root, steal])), UnexpectedAuthorizationError);
});

test("the payment's own transfer must be XLM, from the organizer, to the Purse contract", () => {
  const other = Keypair.random().publicKey();
  const only = (call: xdr.SorobanAuthorizedInvocation) => refusal(altered((root) => [withChildren(root, [call])]));
  only(transferCall(expected.xlmSac, "transfer", expected.organizer, expected.contractId, PAID))();
  assert.throws(only(transferCall(deployment.reflector, "transfer", expected.organizer, expected.contractId, PAID)), UnexpectedAuthorizationError);
  assert.throws(only(transferCall(expected.xlmSac, "approve", expected.organizer, expected.contractId, PAID)), UnexpectedAuthorizationError);
  assert.throws(only(transferCall(expected.xlmSac, "transfer", other, expected.contractId, PAID)), UnexpectedAuthorizationError);
});

test("a call that pays nobody may not carry a transfer", () => {
  const tx = parse(create);
  const op = tx.operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
  const pull = transferCall(expected.xlmSac, "transfer", expected.organizer, expected.contractId, 1n);
  const auth = [new xdr.SorobanAuthorizationEntry({ credentials: op.auth![0].credentials, rootInvocation: withChildren(op.auth![0].rootInvocation, [pull]) })];
  const text = TransactionBuilder.cloneFrom(tx).clearOperations().addOperation(Operation.invokeHostFunction({ func: op.func, auth })).build().toXDR();
  assert.throws(refusal(text), UnexpectedAuthorizationError);
});

test("another contract, no authorization, or a wrapped transaction is refused", () => {
  assert.throws(refusal(pay, { contractId: deployment.previousContracts[0].contractId }), UnexpectedAuthorizationError);
  assert.throws(refusal(create, { contractId: deployment.previousContracts[0].contractId }), UnexpectedAuthorizationError);
  assert.throws(refusal(altered(() => [])), UnexpectedAuthorizationError);
  const bump = TransactionBuilder.buildFeeBumpTransaction(Keypair.random(), "100000", parse(pay), Networks.TESTNET);
  assert.ok(bump instanceof FeeBumpTransaction);
  assert.throws(refusal(bump.toXDR()), UnexpectedAuthorizationError);
});

test("a refused payment may not carry a transfer", () => {
  assert.throws(refusal(pay, { refused: true }), UnexpectedAuthorizationError);
  refusal(altered((root) => [withChildren(root, [])]), { refused: true })();
});

test("a network fee no real run needs is not signed, and a payment has the lower ceiling", () => {
  const withFee = (text: string, xlm: number) => TransactionBuilder.cloneFrom(parse(text), { fee: String(xlm * 1e7) }).build().toXDR();
  refusal(withFee(pay, 20))();
  assert.throws(refusal(withFee(pay, 30)), FeeTooHighError);
  refusal(withFee(create, 30))(); // saving a long list when rent is high
  assert.throws(refusal(withFee(create, 110)), FeeTooHighError);
});

test("a payment above what was shown is not signed", () => {
  assert.throws(refusal(pay, { maxStroops: PAID - 1n }), AmountMovedError);
});

/** A claim as the contract asks for it: one call, no transfer of the winner's own. */
function claimTx(args: xdr.ScVal[], { fee = "30000000", name = "claim", children = [] as xdr.SorobanAuthorizedInvocation[] } = {}): string {
  const tx = parse(create);
  const op = tx.operations[0] as { auth?: xdr.SorobanAuthorizationEntry[] };
  const call = new xdr.InvokeContractArgs({ contractAddress: new Address(expected.contractId).toScAddress(), functionName: name, args });
  const auth = [
    new xdr.SorobanAuthorizationEntry({
      credentials: op.auth![0].credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call), subInvocations: children }),
    }),
  ];
  return TransactionBuilder.cloneFrom(tx, { fee }).clearOperations().addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(call), auth })).build().toXDR();
}
const claimArgs = (runId: bigint, entry: number, to: string) => [nativeToScVal(runId, { type: "u64" }), nativeToScVal(entry, { type: "u32" }), new Address(to).toScVal(), nativeToScVal(Buffer.alloc(64), { type: "bytes" })];

test("a winner signs a claim only for the prize on screen, into their own wallet", () => {
  const me = expected.organizer;
  const other = Keypair.random().publicKey();
  const claim = { claim: { runId: 1500n, entryIndex: 2 } };
  refusal(claimTx(claimArgs(1500n, 2, me)), claim)();
  assert.throws(refusal(claimTx(claimArgs(1501n, 2, me)), claim), UnexpectedAuthorizationError);
  assert.throws(refusal(claimTx(claimArgs(1500n, 1, me)), claim), UnexpectedAuthorizationError);
  assert.throws(refusal(claimTx(claimArgs(1500n, 2, other)), claim), UnexpectedAuthorizationError);
  // Nothing else may be signed on a claim page, and no claim anywhere else.
  assert.throws(refusal(pay, claim), UnexpectedAuthorizationError);
  assert.throws(refusal(create, claim), UnexpectedAuthorizationError);
  assert.throws(refusal(claimTx(claimArgs(1500n, 2, me))), UnexpectedAuthorizationError);
  // Collecting a prize never moves the winner's own money, and never costs more than a prize.
  assert.throws(refusal(claimTx(claimArgs(1500n, 2, me), { children: [transferCall(expected.xlmSac, "transfer", me, other, 1n)] }), claim), UnexpectedAuthorizationError);
  assert.throws(refusal(claimTx(claimArgs(1500n, 2, me), { fee: "300000000" }), claim), FeeTooHighError);
});
