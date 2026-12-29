import { Buffer } from "buffer";
import { Address, buildInvocationTree, FeeBumpTransaction, hash, nativeToScVal, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import deploymentJson from "../../../deployments/testnet.json";
import { FeeTooHighError, UnexpectedAuthorizationError } from "./authorization";
import { Client as GeneratedClasp } from "./generated-clasp/index";
import type { BallotKeys, Seat } from "./ballot";
import { bytesToHex, encodeNewEntry, hexToBytes, normalizeDestination, retryRead, TransactionFailedError, txHashOf, wasNotApplied, type NewEntry, type SignTransaction } from "./index";
import { allowNextRunNumbers } from "./runNumbers";

/**
 * Clasp holds prize money that was locked before the judging, and pays it only to the winners enough
 * judges signed with their passkeys. The rules are in contracts/clasp/src/lib.rs.
 */

export interface Judge {
  name: string;
  /** The passkey's public key, an uncompressed P-256 point, as hex. */
  keyHex: string;
}

export interface Vote {
  judge: number;
  listHex: string;
  turn: number;
  at: number;
}

export interface Lock {
  id: bigint;
  sponsor: string;
  name: string;
  promisedCents: bigint;
  held: bigint;
  judges: Judge[];
  needed: number;
  lockedAt: number;
  decideBy: number;
  votes: Vote[];
  /** The list enough judges agreed on, the only one the lock pays. It stands until as many agree on another. */
  agreedHex: string | null;
  /** When the judges first agreed. */
  agreedAt: number | null;
  state: { kind: "locked" } | { kind: "paid"; runId: bigint } | { kind: "returned" };
}

/** When the sponsor may take unpaid money back: after the deadline. Once the judges have agreed, the winners get a week more, from the deadline or a later agreement. */
export function freeAfter(lock: Pick<Lock, "decideBy" | "agreedAt">): number {
  return lock.agreedAt === null ? lock.decideBy : Math.max(lock.decideBy, lock.agreedAt) + 7 * 86_400;
}

/** The same for a judging in secret: a week more once enough sheets are in to be counted. */
export function sealedFreeAfter(lock: Pick<Lock, "decideBy" | "needed">, ballot: Pick<Ballot, "cast" | "leftOutAt">): number {
  return ballot.cast.filter(Boolean).length >= lock.needed ? Math.max(lock.decideBy, ballot.leftOutAt ?? 0) + 7 * 86_400 : lock.decideBy;
}

/** From here on, judges who scored but haven't covered for a missing one can be left out too. */
export const leaveOutAfter = (lock: Pick<Lock, "decideBy">, ballot: Pick<Ballot, "leftOutAt">): number => Math.max(lock.decideBy, ballot.leftOutAt ?? 0) + 2 * 86_400;

/** Locks are numbered from here. Lower numbers were on the first version of the contract, see `clasp.previous` in the deployment file. */
export const FIRST_LOCK_ID = BigInt(deploymentJson.clasp.firstLockId);

/** A sealed judging: who may win, what each place gets, and which judges have scored. */
export interface Ballot {
  entries: { label: string; destination: NewEntry["destination"] }[];
  /** Cents for the first place, the second, and so on. */
  prizes: bigint[];
  top: number;
  keysHex: string[];
  /** Has this judge handed in a sheet? */
  cast: boolean[];
  /** Has this judge taken the missing judges out of their sheet? Only asked for when somebody is missing. */
  covered: boolean[];
  /** Judges who scored, but were left out because they didn't do that in time. */
  leftOut: boolean[];
  /** When somebody was last left out. The others then have to cover once more. */
  leftOutAt: number | null;
}

/** What the contract says about paying a list now. */
export interface Ready {
  listHex: string;
  signed: number;
  needed: number;
  /** Is this the list the lock pays? */
  agreed: boolean;
  cents: bigint;
  /** XLM it takes at this moment's rate, or 0 when Purse trusts no price. */
  stroops: bigint;
  held: bigint;
  freeAfter: number;
}

/** A passkey's approval, as the contract takes it. */
export interface Assertion {
  authenticatorData: Uint8Array;
  clientData: Uint8Array;
  /** r and s, 32 bytes each, with s in the lower half. */
  signature: Uint8Array;
}

export interface ClaspOptions {
  signTransaction?: SignTransaction;
  /** Who pays the network fee of a signed call. */
  publicKey?: string;
  contractId?: string;
  resendRejected?: boolean;
  timeoutInSeconds?: number;
}

const MAX_FEE = 1_000_000_000n;
const INCLUSION_FEE = "1000000";
const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const sha256 = (bytes: Uint8Array): Uint8Array => Uint8Array.from(hash(Buffer.from(bytes) as never));
const symbol = (s: string) => xdr.ScVal.scvSymbol(s);
const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(b) as never);
const digest = (...parts: xdr.ScVal[]) => bytesToHex(sha256(xdr.ScVal.scvVec(parts).toXdr() as Uint8Array));

export class ClaspClient {
  readonly contractId: string;
  private readonly gen: any;
  private readonly options: ClaspOptions;

  constructor(options: ClaspOptions = {}) {
    this.options = options;
    this.contractId = options.contractId ?? deploymentJson.clasp.contractId;
    this.gen = this.generated();
  }

  private generated(signing: object = {}): any {
    return new GeneratedClasp({ contractId: this.contractId, rpcUrl: deploymentJson.rpcUrl, networkPassphrase: deploymentJson.networkPassphrase, ...signing } as any);
  }

  /**
   * What judges sign, worked out here and not asked from anyone: the name of this exact list, in
   * this lock, on this contract. The contract computes the same (`list_hash`), so a server that
   * showed one list and asked for a signature under another would get a useless signature.
   */
  listHash(id: bigint, winners: NewEntry[]): string {
    const args = this.gen.spec.funcArgsToScVals("list_hash", { id, winners: winners.map(encodeNewEntry) }) as xdr.ScVal[];
    return digest(symbol("purse_clasp_list_v1"), new Address(this.contractId).toScVal(), args[0], args[1]);
  }

  /** The 32 bytes a judge's passkey approves. */
  challenge(id: bigint, judge: number, listHex: string, turn: number): Uint8Array {
    return hexToBytes(
      digest(
        symbol("purse_clasp_sign_v1"),
        bytes(sha256(new TextEncoder().encode(deploymentJson.networkPassphrase))),
        new Address(this.contractId).toScVal(),
        nativeToScVal(id, { type: "u64" }),
        nativeToScVal(judge, { type: "u32" }),
        bytes(hexToBytes(listHex)),
        nativeToScVal(turn, { type: "u32" }),
      ),
    );
  }

  async getLock(id: bigint): Promise<Lock | null> {
    const raw = (await retryRead<any>(() => this.gen.get_lock({ id }))).result;
    return raw ? normalizeLock(raw) : null;
  }

  async ready(id: bigint, winners: NewEntry[]): Promise<Ready> {
    const r = (await retryRead<any>(() => this.gen.ready({ id, winners: winners.map(encodeNewEntry) }))).result;
    return { listHex: bytesToHex(r.list), signed: Number(r.signed), needed: Number(r.needed), agreed: r.agreed === true, cents: BigInt(r.cents), stroops: BigInt(r.stroops), held: BigInt(r.held), freeAfter: Number(r.free_after) };
  }

  /** Runs `open` on the network's own copy of the contract without sending it. False: the contract refuses. */
  async wouldOpen(id: bigint, winners: NewEntry[]): Promise<boolean> {
    // A dropped connection must not read as a refusal, so ask something harmless of the same service first.
    const ready = await this.ready(id, winners);
    try {
      const tx = await this.gen.open({ id, winners: winners.map(encodeNewEntry) });
      return tx.result?.tag === "Paid";
    } catch (e) {
      if (/HostError|Error\(|simulation/i.test(String((e as Error)?.message ?? e))) return false;
      if (!ready.agreed) return false;
      throw e;
    }
  }

  async lock(p: { sponsor: string; name: string; promisedCents: bigint; judges: Judge[]; needed: number; decideBy: number; stroops: bigint }): Promise<{ id: bigint; txHash: string }> {
    const { result, txHash } = await this.submit(p.sponsor, { fn: "lock", pays: p.stroops }, (gen) =>
      gen.lock({
        sponsor: p.sponsor,
        name: p.name,
        promised_cents: p.promisedCents,
        judges: p.judges.map((j) => ({ name: j.name, key: Buffer.from(hexToBytes(j.keyHex)) })),
        needed: p.needed,
        decide_by: BigInt(p.decideBy),
        stroops: p.stroops,
      }),
    );
    return { id: BigInt(result), txHash };
  }

  /** Deliver a judge's approval. Whoever sends it only pays the fee. */
  async sign(p: { id: bigint; judge: number; listHex: string; turn: number; assertion: Assertion }): Promise<{ txHash: string }> {
    const { txHash } = await this.submit(this.payer(), { fn: "sign" }, (gen) =>
      gen.sign({
        id: p.id,
        judge: p.judge,
        list: Buffer.from(hexToBytes(p.listHex)),
        turn: p.turn,
        assertion: encodeAssertion(p.assertion),
      }),
    );
    return { txHash };
  }

  /** Pay the signed winners. Whoever sends it only pays the fee. */
  async open(id: bigint, winners: NewEntry[]): Promise<{ paid: boolean; runId: bigint; txHash: string }> {
    const { result, txHash } = await this.submit(this.payer(), { fn: "open" }, async (gen) => {
      const tx = await gen.open({ id, winners: winners.map(encodeNewEntry) });
      // It saves a run, so it needs the same room for other people's runs as an ordinary save.
      if (tx.simulation?.transactionData) allowNextRunNumbers(tx.simulation.transactionData, deploymentJson.contractId);
      return tx;
    });
    return { paid: result.tag === "Paid", runId: BigInt(result.values[0]), txHash };
  }

  /** Lock prize money for a judging in secret. What the prizes add up to is the promise. */
  async lockSealed(p: { sponsor: string; name: string; judges: (Judge & BallotKeys)[]; needed: number; decideBy: number; stroops: bigint; entries: Ballot["entries"]; prizes: bigint[]; top: number }): Promise<{ id: bigint; txHash: string }> {
    const { result, txHash } = await this.submit(p.sponsor, { fn: "lock_sealed", pays: p.stroops }, (gen) =>
      gen.lock_sealed({
        sponsor: p.sponsor,
        name: p.name,
        judges: p.judges.map((j) => ({ name: j.name, key: Buffer.from(hexToBytes(j.keyHex)) })),
        needed: p.needed,
        decide_by: BigInt(p.decideBy),
        stroops: p.stroops,
        jury: {
          entries: p.entries.map((e) => ({ label: e.label, destination: encodeNewEntry({ ...e, usdCents: 1n }).destination })),
          prizes: p.prizes,
          top: p.top,
          ballots: p.judges.map((j) => ({ keys: Buffer.from(hexToBytes(j.keysHex)), proof: Buffer.from(hexToBytes(j.proofHex)) })),
        },
      }),
    );
    return { id: BigInt(result), txHash };
  }

  async getBallot(id: bigint): Promise<Ballot | null> {
    const raw = (await retryRead<any>(() => this.gen.get_ballot({ id }))).result;
    if (!raw) return null;
    const flags = (bits: unknown) => raw.keys.map((_: unknown, i: number) => (Number(bits) & (1 << i)) !== 0);
    return {
      entries: raw.entries.map((e: any) => ({ label: String(e.label), destination: normalizeDestination(e.destination) })),
      prizes: raw.prizes.map((p: any) => BigInt(p)),
      top: Number(raw.top),
      keysHex: raw.keys.map((k: any) => bytesToHex(k)),
      cast: flags(raw.cast),
      covered: flags(raw.covered),
      leftOut: flags(raw.left_out ?? 0),
      leftOutAt: Number(raw.left_out_at ?? 0) || null,
    };
  }

  seat(id: bigint, judge: number, b: Ballot): Seat {
    return { lockId: id, judge, keysHex: b.keysHex, entries: b.entries.length, top: b.top, contractId: this.contractId };
  }

  /** A judge's sealed scores as the chain has them, 64 bytes for every entry. */
  async getSheet(id: bigint, judge: number): Promise<string | null> {
    const raw = (await retryRead<any>(() => this.gen.get_sheet({ id, judge }))).result;
    return raw ? bytesToHex(raw) : null;
  }

  /** Asks the contract whether it would take this sheet, without sending it. */
  async checkSheet(id: bigint, judge: number, sheet: Uint8Array): Promise<boolean> {
    return (await retryRead<any>(() => this.gen.check_sheet({ id, judge, sheet: Buffer.from(sheet) }))).result === true;
  }

  async cast(p: { id: bigint; judge: number; sheet: Uint8Array; assertion: Assertion }): Promise<{ txHash: string }> {
    const { txHash } = await this.submit(this.payer(), { fn: "cast" }, (gen) => gen.cast({ id: p.id, judge: p.judge, sheet: Buffer.from(p.sheet), assertion: encodeAssertion(p.assertion) }));
    return { txHash };
  }

  async cover(id: bigint, judge: number, cover: Uint8Array): Promise<{ txHash: string }> {
    const { txHash } = await this.submit(this.payer(), { fn: "cover" }, (gen) => gen.cover({ id, judge, cover: Buffer.from(cover) }));
    return { txHash };
  }

  /** Leave out the judges who scored but don't cover for a missing one. Anyone can, two days after the deadline. */
  async leaveOut(id: bigint): Promise<{ txHash: string }> {
    const { txHash } = await this.submit(this.payer(), { fn: "leave_out" }, (gen) => gen.leave_out({ id }));
    return { txHash };
  }

  /** Each entry's total. The contract refuses while a sheet that counts is missing. */
  async totals(id: bigint): Promise<number[]> {
    return (await retryRead<any>(() => this.gen.totals({ id }))).result.map(Number);
  }

  /** Add up the sheets and pay the highest totals. Whoever sends it only pays the fee. */
  async count(id: bigint): Promise<{ paid: boolean; runId: bigint; txHash: string }> {
    const { result, txHash } = await this.submit(this.payer(), { fn: "count" }, async (gen) => {
      const tx = await gen.count({ id });
      if (tx.simulation?.transactionData) allowNextRunNumbers(tx.simulation.transactionData, deploymentJson.contractId);
      return tx;
    });
    return { paid: result.tag === "Paid", runId: BigInt(result.values[0]), txHash };
  }

  async giveBack(id: bigint): Promise<{ stroops: bigint; txHash: string }> {
    const { result, txHash } = await this.submit(this.payer(), { fn: "give_back" }, (gen) => gen.give_back({ id }));
    return { stroops: BigInt(result), txHash };
  }

  /** Put more XLM into a lock, for example when its price has fallen. Anyone can, and what isn't needed goes back to the sponsor. */
  async add(p: { id: bigint; from: string; stroops: bigint }): Promise<{ txHash: string }> {
    const { txHash } = await this.submit(p.from, { fn: "add", pays: p.stroops }, (gen) => gen.add({ from: p.from, id: p.id, stroops: p.stroops }));
    return { txHash };
  }

  private payer(): string {
    if (!this.options.publicKey) throw new Error("ClaspClient: publicKey is needed to send this");
    return this.options.publicKey;
  }

  private async submit(publicKey: string, expected: ClaspCall, call: (gen: any) => Promise<any>): Promise<{ result: any; txHash: string }> {
    const sign = this.options.signTransaction;
    if (!sign) throw new Error("ClaspClient: signTransaction is needed to send this");
    const gen = this.generated({
      publicKey,
      signTransaction: async (transaction: string) => {
        assertClaspCall(transaction, publicKey, this.contractId, expected);
        return sign(transaction, { address: publicKey, networkPassphrase: deploymentJson.networkPassphrase });
      },
    });
    const options = { fee: INCLUSION_FEE, timeoutInSeconds: this.options.timeoutInSeconds ?? 300 };
    const timed = new Proxy(gen, { get: (target, name) => (typeof target[name] === "function" ? (args: unknown) => target[name](args, options) : target[name]) });
    for (let attempt = 1; ; attempt++) {
      const tx = await retryRead(() => call(timed));
      try {
        // `sign`, `open` and `give_back` need nobody's authority, so the SDK would take them for reads.
        const sent = await tx.signAndSend({ force: true });
        const txHash = txHashOf(sent);
        if (!txHash) throw new Error("ClaspClient: sent, but no transaction hash came back");
        if (sent.getTransactionResponse?.status === "FAILED") throw new TransactionFailedError(txHash);
        return { result: sent.result, txHash };
      } catch (e) {
        if (attempt >= (this.options.resendRejected ? 3 : 1) || !wasNotApplied(e)) throw e;
        await new Promise((resolve) => setTimeout(resolve, 5_000));
      }
    }
  }
}

interface ClaspCall {
  fn: "lock" | "lock_sealed" | "sign" | "open" | "cast" | "cover" | "leave_out" | "count" | "give_back" | "add";
  /** XLM the signer agreed to move into the lock. Nothing else may ask for authority. */
  pays?: bigint;
}

const encodeAssertion = (a: Assertion) => ({ authenticator_data: Buffer.from(a.authenticatorData), client_data: Buffer.from(a.clientData), signature: Buffer.from(a.signature) });

/** Nothing is signed that wasn't expected: only putting money into a lock may ask for authority, for one transfer of the amount on screen. */
export function assertClaspCall(transaction: string, signer: string, contractId: string, expected: ClaspCall): void {
  const tx = TransactionBuilder.fromXDR(transaction, deploymentJson.networkPassphrase);
  if (tx instanceof FeeBumpTransaction) throw new UnexpectedAuthorizationError("a fee-bump transaction");
  if (BigInt(tx.fee) > MAX_FEE) throw new FeeTooHighError(BigInt(tx.fee));
  const [operation, ...others] = tx.operations;
  if (others.length > 0 || operation?.type !== "invokeHostFunction") throw new UnexpectedAuthorizationError("more than one operation");
  const auth = operation.auth ?? [];
  if (expected.pays === undefined) {
    if (auth.length > 0) throw new UnexpectedAuthorizationError(`${expected.fn} asked for authority it doesn't need`);
    return;
  }
  type Node = { type: string; args: { source?: string; function?: string; args?: unknown[] }; invocations: Node[] };
  if (auth.length !== 1) throw new UnexpectedAuthorizationError(`${auth.length} authorizations instead of one`);
  const root = buildInvocationTree(auth[0].rootInvocation) as unknown as Node;
  const [transfer, ...more] = root.invocations;
  const [from, to, amount] = transfer?.args.args ?? [];
  const asked = root.args.source === contractId && root.args.function === expected.fn && more.length === 0 && transfer?.args.source === deploymentJson.xlmSac && transfer.args.function === "transfer" && transfer.invocations.length === 0 && from === signer && to === contractId && amount === expected.pays;
  if (!asked) throw new UnexpectedAuthorizationError("something other than locking the amount shown");
}

function normalizeLock(raw: any): Lock {
  const state = raw.state.tag === "Paid" ? ({ kind: "paid", runId: BigInt(raw.state.values[0]) } as const) : raw.state.tag === "Returned" ? ({ kind: "returned" } as const) : ({ kind: "locked" } as const);
  return {
    id: BigInt(raw.id),
    sponsor: String(raw.sponsor),
    name: String(raw.name),
    promisedCents: BigInt(raw.promised_cents),
    held: BigInt(raw.held),
    judges: raw.judges.map((j: any) => ({ name: String(j.name), keyHex: bytesToHex(j.key) })),
    needed: Number(raw.needed),
    lockedAt: Number(raw.locked_at),
    decideBy: Number(raw.decide_by),
    votes: raw.votes.map((v: any) => ({ judge: Number(v.judge), listHex: bytesToHex(v.list), turn: Number(v.turn), at: Number(v.at) })),
    agreedHex: raw.agreed ? bytesToHex(raw.agreed) : null,
    agreedAt: raw.agreed ? Number(raw.agreed_at) : null,
    state,
  };
}

/** A browser gives a signature as DER; the contract takes r and s, 32 bytes each, s in the lower half. */
export function rawSignature(der: Uint8Array): Uint8Array {
  const out = new Uint8Array(64);
  let at = 2;
  if (der[0] !== 0x30) throw new Error("not a DER signature");
  const numbers = [0, 1].map(() => {
    if (der[at] !== 0x02) throw new Error("not a DER signature");
    const length = der[at + 1];
    const value = BigInt(`0x${bytesToHex(der.subarray(at + 2, at + 2 + length))}`);
    at += 2 + length;
    return value;
  });
  if (numbers[1] > P256_ORDER / 2n) numbers[1] = P256_ORDER - numbers[1];
  numbers.forEach((n, i) => out.set(hexToBytes(n.toString(16).padStart(64, "0")), i * 32));
  return out;
}

