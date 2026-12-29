import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { Account, Address, Keypair, nativeToScVal, Networks, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { UnexpectedAuthorizationError } from "../src/authorization";
import { assertClaspCall, ClaspClient, rawSignature } from "../src/clasp";
import { bytesToHex, deployment } from "../src/index";

const d = deployment as typeof deployment & { clasp: { contractId: string }; sampleWinners: { walletA: string; walletB: string } };
const clasp = d.clasp.contractId;

// Lock 6 and its three winners, as scripts/clasp-demo.mjs made them. The two hashes below were read once
// from that contract's own `list_hash` and `challenge` views, so a drift in our copy fails here. It was the
// first version of the lock; both names are made the same way since.
const FIRST = "CBO6JD346GNK2WRCFX75RLFWN6ATOXWSL5WXTJ5S46FKETWJBL3F34FC";
const winners = ["Ada O.", "Zainab K.", "Tomi A."].map((label, i) => ({ label, usdCents: 1_000n, destination: { kind: "wallet" as const, address: i % 2 ? d.sampleWinners.walletB : d.sampleWinners.walletA } }));
const LIST = "89aa214a56423a1fc13bfa601069438dbff446e29c6ff73a2142d2b3cdd9ea02";
const CHALLENGE = "89147015fe32f71b8f36b86286603a245dc90e384364c0258eb3feb67bdff9e2";

test("our name for a list and our challenge are the contract's", () => {
  const client = new ClaspClient({ contractId: FIRST });
  assert.equal(client.listHash(6n, winners), LIST);
  assert.equal(bytesToHex(client.challenge(6n, 0, LIST, 1)), CHALLENGE);
});

test("another lock, judge, turn or list has another challenge", () => {
  const client = new ClaspClient({ contractId: FIRST });
  const other = bytesToHex(client.challenge(6n, 0, LIST, 1));
  assert.notEqual(bytesToHex(client.challenge(7n, 0, LIST, 1)), other);
  assert.notEqual(bytesToHex(client.challenge(6n, 1, LIST, 1)), other);
  assert.notEqual(bytesToHex(client.challenge(6n, 0, LIST, 2)), other);
  assert.notEqual(client.listHash(6n, [{ ...winners[0], usdCents: 1_001n }, ...winners.slice(1)]), LIST);
});

// ---- rawSignature ---------------------------------------------------------

const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const hex = (n: bigint) => n.toString(16).padStart(64, "0");
/** DER for r and s, the way a browser hands them over: minimal length, a 00 in front when the top bit is set. */
function der(r: bigint, s: bigint): Buffer {
  const int = (n: bigint) => {
    let h = n.toString(16);
    if (h.length % 2) h = `0${h}`;
    let b = Buffer.from(h, "hex");
    if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
    return Buffer.concat([Buffer.from([2, b.length]), b]);
  };
  const body = Buffer.concat([int(r), int(s)]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}

test("a DER signature becomes r and s, 32 bytes each, with leading zeros dropped and padded back", () => {
  const raw = rawSignature(der(0x1234n, 0x5678n));
  assert.equal(raw.length, 64);
  assert.equal(bytesToHex(raw), hex(0x1234n) + hex(0x5678n));
  // A top bit set makes DER add a 00 byte, so the number is 33 bytes long there.
  const high = (1n << 255n) | 5n;
  assert.equal(bytesToHex(rawSignature(der(high, 3n))), hex(high) + hex(3n));
});

test("a high s is turned into the low s of the same signature", () => {
  const s = P256_ORDER - 7n;
  assert.equal(bytesToHex(rawSignature(der(9n, s))), hex(9n) + hex(7n));
  const low = P256_ORDER / 2n;
  assert.equal(bytesToHex(rawSignature(der(9n, low))), hex(9n) + hex(low));
});

test("a real P-256 signature from node:crypto comes out 64 bytes with a low s", () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  for (let i = 0; i < 20; i++) {
    const raw = rawSignature(sign("sha256", Buffer.from(`message ${i}`), privateKey));
    assert.equal(raw.length, 64);
    assert.ok(BigInt(`0x${bytesToHex(raw.subarray(32))}`) <= P256_ORDER / 2n);
  }
});

test("bytes that are not a DER signature are refused", () => {
  assert.throws(() => rawSignature(new Uint8Array([0x31, 0, 0])), /DER/);
  assert.throws(() => rawSignature(new Uint8Array([0x30, 4, 0x03, 1, 0, 0x02, 1, 1])), /DER/);
  // Cut short, it still refuses, only with a plainer message.
  assert.throws(() => rawSignature(new Uint8Array([0x30, 2, 0x02, 1])));
  assert.throws(() => rawSignature(new Uint8Array(0)));
});

// ---- assertClaspCall ------------------------------------------------------

const signer = Keypair.random().publicKey();
const AMOUNT = 2_500_000_000n;

const fnCall = (contract: string, name: string, args: xdr.ScVal[], subInvocations: xdr.SorobanAuthorizedInvocation[] = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: name, args })),
    subInvocations,
  });
const transfer = (from: string, to: string, amount: bigint, contract: string = d.xlmSac) =>
  fnCall(contract, "transfer", [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })]);
const lockRoot = (children: xdr.SorobanAuthorizedInvocation[], contract = clasp) => fnCall(contract, "lock", [], children);
const entry = (root: xdr.SorobanAuthorizedInvocation) => new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: root });

/** A transaction calling `fn` on `contract` with these authorizations. */
function built(fn: string, auth: xdr.SorobanAuthorizationEntry[], contract = clasp, fee = "1000000") {
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args: [] }));
  return new TransactionBuilder(new Account(signer, "1"), { fee, networkPassphrase: Networks.TESTNET, timebounds: { minTime: 0, maxTime: 0 } })
    .addOperation(Operation.invokeHostFunction({ func, auth }))
    .build();
}
const goodLock = () => built("lock", [entry(lockRoot([transfer(signer, clasp, AMOUNT)]))]).toXDR();
const check = (xdrText: string, expected: Parameters<typeof assertClaspCall>[3] = { fn: "lock", pays: AMOUNT }) => () => assertClaspCall(xdrText, signer, clasp, expected);

test("the shape of a real lock transaction is accepted", () => {
  check(goodLock())();
});

test("a lock on another contract is refused", () => {
  const elsewhere = d.contractId;
  assert.throws(check(built("lock", [entry(lockRoot([transfer(signer, clasp, AMOUNT)], elsewhere))]).toXDR()), UnexpectedAuthorizationError);
});

test("a lock that moves another amount, from or to someone else, or through another token, is refused", () => {
  const thief = Keypair.random().publicKey();
  for (const call of [transfer(signer, clasp, AMOUNT + 1n), transfer(signer, thief, AMOUNT), transfer(thief, clasp, AMOUNT), transfer(signer, clasp, AMOUNT, d.reflector)]) {
    assert.throws(check(built("lock", [entry(lockRoot([call]))]).toXDR()), UnexpectedAuthorizationError);
  }
});

test("a lock may not carry a second transfer, a second authorization or none", () => {
  const thief = Keypair.random().publicKey();
  const pay = transfer(signer, clasp, AMOUNT);
  assert.throws(check(built("lock", [entry(lockRoot([pay, transfer(signer, thief, 1n)]))]).toXDR()), UnexpectedAuthorizationError);
  assert.throws(check(built("lock", [entry(lockRoot([pay])), entry(lockRoot([transfer(signer, thief, 1n)]))]).toXDR()), UnexpectedAuthorizationError);
  assert.throws(check(built("lock", []).toXDR()), UnexpectedAuthorizationError);
  assert.throws(check(built("lock", [entry(lockRoot([]))]).toXDR()), UnexpectedAuthorizationError);
});

test("a lock whose root is another function is refused", () => {
  const root = fnCall(clasp, "open", [], [transfer(signer, clasp, AMOUNT)]);
  assert.throws(check(built("lock", [entry(root)]).toXDR()), UnexpectedAuthorizationError);
});

test("adding XLM may move the amount shown and nothing else", () => {
  const add = (call: xdr.SorobanAuthorizedInvocation) => check(built("add", [entry(fnCall(clasp, "add", [], [call]))]).toXDR(), { fn: "add", pays: AMOUNT });
  add(transfer(signer, clasp, AMOUNT))();
  assert.throws(add(transfer(signer, clasp, AMOUNT + 1n)), UnexpectedAuthorizationError);
  assert.throws(check(goodLock(), { fn: "add", pays: AMOUNT }), UnexpectedAuthorizationError);
});

test("sign and open take no authorization at all", () => {
  for (const fn of ["sign", "open", "give_back"] as const) {
    check(built(fn, []).toXDR(), { fn })();
    assert.throws(check(built(fn, [entry(fnCall(clasp, fn, []))]).toXDR(), { fn }), UnexpectedAuthorizationError);
    assert.throws(check(built(fn, [entry(fnCall(clasp, fn, [], [transfer(signer, clasp, 1n)]))]).toXDR(), { fn }), UnexpectedAuthorizationError);
  }
});
