import { Buffer } from "buffer";
import { rpc } from "@stellar/stellar-sdk";
import { SentTransaction } from "@stellar/stellar-sdk/contract";
import deploymentJson from "../../../deployments/testnet.json";
import { assertExpectedAuthorization, type ExpectedCall } from "./authorization";
import { contractForRun, purseContracts } from "./contracts";
import { Client as GeneratedClient } from "./generated/index";
import { allowNextRunNumbers, runStorageKey } from "./runNumbers";
import {
  buildClaimMessage,
  bytesToHex,
  encodeMuxedAddress,
  hexToBytes,
  parseMuxedAddress,
  stroopsForUsdCents,
} from "./encoding";

export { buildClaimMessage, encodeMuxedAddress, parseMuxedAddress, stroopsForUsdCents, bytesToHex, hexToBytes };
export { AmountMovedError, FeeTooHighError, UnexpectedAuthorizationError } from "./authorization";
export * as generated from "./generated/index";
export { contractForRun, purseContracts, type PurseContract } from "./contracts";
export { default as deployment } from "../../../deployments/testnet.json";

// ---------------------------------------------------------------------------
// Normalized facade types
// ---------------------------------------------------------------------------

export type SignTransaction = (
  xdr: string,
  opts: { address: string; networkPassphrase: string },
) => Promise<{ signedTxXdr: string }> | { signedTxXdr: string };

export type Destination =
  | { kind: "wallet"; address: string }
  | { kind: "muxed"; address: string; id: bigint }
  | { kind: "claim"; pubkeyHex: string };

export type EntryStatus = "pending" | "paid" | "held" | "claimed" | "reclaimed";

export type RefusalReason =
  | "reflector_unavailable"
  | "redstone_unavailable"
  | "reflector_future"
  | "redstone_future"
  | "reflector_stale"
  | "redstone_stale"
  | "divergent";

export interface Config {
  admin: string;
  reflector: string;
  redstone: string;
  xlmSac: string;
  reflectorMaxAge: number;
  redstoneMaxAge: number;
  maxDivergenceBps: number;
  nextRunId: bigint;
}

export interface Entry {
  index: number;
  label: string;
  usdCents: bigint;
  destination: Destination;
  deadline: number;
  status: EntryStatus;
  stroops: bigint;
  claimedAt: number;
  claimTo: string | null;
}

export interface RateProof {
  reflector: string;
  redstone: string;
  reflectorPrice: bigint;
  redstonePrice: bigint;
  reflectorTs: number;
  redstoneTs: number;
  medianPrice: bigint;
  divergenceBps: number;
  reflectorMaxAge: number;
  redstoneMaxAge: number;
  maxDivergenceBps: number;
  observedAt: number;
}

export interface Refusal {
  reason: RefusalReason;
  reflectorPrice: bigint;
  redstonePrice: bigint;
  reflectorTs: number;
  redstoneTs: number;
  reflectorMaxAge: number;
  redstoneMaxAge: number;
  maxDivergenceBps: number;
  divergenceBps: number;
  observedAt: number;
}

export interface PayoutProof {
  entryIndex: number;
  usdCents: bigint;
  stroops: bigint;
  status: "paid" | "held";
}

export interface Receipt {
  rate: RateProof;
  payouts: PayoutProof[];
  paidUsdCents: bigint;
  paidStroops: bigint;
}

export interface Run {
  id: bigint;
  organizer: string;
  name: string;
  createdAt: number;
  totalUsdCents: bigint;
  status: "created" | "paid";
  entries: Entry[];
  /** One receipt per payment round, in order. */
  receipts: Receipt[];
  /** The last payment round's receipt (null before any payment). */
  receipt: Receipt | null;
  refusals: Refusal[];
}

export type RateQuote = { status: "fresh"; proof: RateProof } | { status: "refused"; refusal: Refusal };

export type PayOutcome = { status: "paid"; receipt: Receipt } | { status: "refused"; refusal: Refusal };

export interface NewEntry {
  label: string;
  usdCents: bigint;
  destination: Destination;
  deadline?: number;
}

export interface PurseClientOptions {
  contractId?: string;
  rpcUrl?: string;
  networkPassphrase?: string;
  horizonUrl?: string;
  publicKey?: string;
  signTransaction?: SignTransaction;
  /** For key-based signers: rebuild and resend a transaction the network certainly did not apply. */
  resendRejected?: boolean;
  /** How long a transaction may wait for the network. Default 300, because a person has to approve it first. */
  timeoutInSeconds?: number;
}

// ---------------------------------------------------------------------------
// Generated-shape normalization (bigint for i128/u64, number for u32/timestamps,
// enum-likes normalized to the string-literal unions above)
// ---------------------------------------------------------------------------

const ENTRY_STATUSES: readonly EntryStatus[] = ["pending", "paid", "held", "claimed", "reclaimed"];
const RUN_STATUSES = ["created", "paid"] as const;
const REFUSAL_REASONS: readonly RefusalReason[] = [
  "reflector_unavailable",
  "redstone_unavailable",
  "reflector_future",
  "redstone_future",
  "reflector_stale",
  "redstone_stale",
  "divergent",
];

function toBigInt(v: unknown, what = "value"): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new TypeError(`${what}: expected integer, got ${v}`);
    return BigInt(v);
  }
  if (typeof v === "string" && /^-?\d+$/.test(v)) return BigInt(v);
  throw new TypeError(`${what}: cannot convert ${typeof v} to bigint`);
}

function toNumber(v: unknown, what = "value"): number {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new TypeError(`${what}: non-finite number`);
    return v;
  }
  if (typeof v === "bigint") {
    if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new RangeError(`${what}: ${v} exceeds Number.MAX_SAFE_INTEGER`);
    }
    return Number(v);
  }
  if (typeof v === "string" && /^-?\d+$/.test(v)) return toNumber(BigInt(v), what);
  if (v === undefined || v === null) return 0;
  throw new TypeError(`${what}: cannot convert ${typeof v} to number`);
}

function pick(obj: Record<string, unknown>, ...names: string[]): unknown {
  for (const n of names) {
    if (obj[n] !== undefined) return obj[n];
  }
  return undefined;
}

function enumToken(v: unknown, what: string): string {
  if (typeof v === "number") {
    if (Number.isInteger(v) && v >= 0 && v < 1024) return `__index:${v}`;
    throw new Error(`${what}: invalid numeric enum value ${v}`);
  }
  if (typeof v === "string") return v.replace(/[_\-\s]/g, "").toLowerCase();
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.tag === "string") return o.tag.replace(/[_\-\s]/g, "").toLowerCase();
    if (typeof o.name === "string") return o.name.replace(/[_\-\s]/g, "").toLowerCase();
  }
  throw new Error(`${what}: unsupported enum encoding ${JSON.stringify(v)}`);
}

function normEnum<T extends string>(v: unknown, values: readonly T[], what: string): T {
  const token = enumToken(v, what);
  if (token.startsWith("__index:")) {
    const idx = Number(token.slice("__index:".length));
    if (idx < values.length) return values[idx];
    throw new Error(`${what}: enum index ${idx} out of range`);
  }
  for (const value of values) {
    if (value.replace(/_/g, "") === token) return value;
  }
  throw new Error(`${what}: unknown enum variant ${JSON.stringify(v)} (expected one of ${values.join(", ")})`);
}

function anyToBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return new Uint8Array(v);
  if (Array.isArray(v)) return Uint8Array.from(v as number[]);
  if (typeof v === "string") {
    if (/^(0x)?[0-9a-fA-F]{64}$/.test(v)) return hexToBytes(v);
    return new Uint8Array(Buffer.from(v, "base64"));
  }
  if (v && ArrayBuffer.isView(v as ArrayBufferView)) {
    const view = v as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  throw new TypeError("cannot convert value to bytes");
}

export function normalizeDestination(v: unknown): Destination {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || typeof o.tag !== "string") {
    throw new Error(`Unexpected EntryDestination encoding: ${JSON.stringify(v)}`);
  }
  const values = Array.isArray(o.values) ? (o.values as unknown[]) : [];
  const tag = o.tag.replace(/[_\-\s]/g, "").toLowerCase();
  if (tag === "wallet") {
    return { kind: "wallet", address: String(values[0]) };
  }
  if (tag === "muxed") {
    return { kind: "muxed", address: String(values[0]), id: toBigInt(values[1], "muxed id") };
  }
  if (tag === "claim") {
    return { kind: "claim", pubkeyHex: bytesToHex(anyToBytes(values[0])) };
  }
  throw new Error(`Unknown EntryDestination variant: ${o.tag}`);
}

function normalizeRateProof(v: unknown): RateProof {
  const o = v as Record<string, unknown>;
  return {
    reflector: String(o.reflector),
    redstone: String(o.redstone),
    reflectorPrice: toBigInt(o.reflector_price, "reflector_price"),
    redstonePrice: toBigInt(o.redstone_price, "redstone_price"),
    reflectorTs: toNumber(o.reflector_ts, "reflector_ts"),
    redstoneTs: toNumber(o.redstone_ts, "redstone_ts"),
    medianPrice: toBigInt(o.median_price, "median_price"),
    divergenceBps: toNumber(o.divergence_bps, "divergence_bps"),
    reflectorMaxAge: toNumber(o.reflector_max_age, "reflector_max_age"),
    redstoneMaxAge: toNumber(o.redstone_max_age, "redstone_max_age"),
    maxDivergenceBps: toNumber(o.max_divergence_bps, "max_divergence_bps"),
    observedAt: toNumber(o.observed_at, "observed_at"),
  };
}

function normalizeRefusal(v: unknown): Refusal {
  const o = v as Record<string, unknown>;
  return {
    reason: normEnum(o.reason, REFUSAL_REASONS, "RefusalReason"),
    reflectorPrice: toBigInt(o.reflector_price, "reflector_price"),
    redstonePrice: toBigInt(o.redstone_price, "redstone_price"),
    reflectorTs: toNumber(o.reflector_ts, "reflector_ts"),
    redstoneTs: toNumber(o.redstone_ts, "redstone_ts"),
    reflectorMaxAge: toNumber(o.reflector_max_age, "reflector_max_age"),
    redstoneMaxAge: toNumber(o.redstone_max_age, "redstone_max_age"),
    maxDivergenceBps: toNumber(o.max_divergence_bps, "max_divergence_bps"),
    divergenceBps: toNumber(o.divergence_bps, "divergence_bps"),
    observedAt: toNumber(o.observed_at, "observed_at"),
  };
}

function normalizePayoutProof(v: unknown): PayoutProof {
  const o = v as Record<string, unknown>;
  const status = normEnum(o.status, ENTRY_STATUSES, "PayoutProof.status");
  if (status !== "paid" && status !== "held") {
    throw new Error(`Unexpected PayoutProof status: ${status}`);
  }
  return {
    entryIndex: toNumber(o.entry_index, "payout.entry_index"),
    usdCents: toBigInt(o.usd_cents, "payout.usd_cents"),
    stroops: toBigInt(o.stroops, "payout.stroops"),
    status,
  };
}

function normalizeReceipt(v: unknown): Receipt {
  const o = v as Record<string, unknown>;
  return {
    rate: normalizeRateProof(o.rate),
    payouts: ((o.payouts as unknown[]) ?? []).map(normalizePayoutProof),
    paidUsdCents: toBigInt(o.paid_usd_cents, "paid_usd_cents"),
    paidStroops: toBigInt(o.paid_stroops, "paid_stroops"),
  };
}

function normalizeEntry(v: unknown, index: number): Entry {
  const o = v as Record<string, unknown>;
  return {
    index: o.index !== undefined ? toNumber(o.index, "entry.index") : index,
    label: String(o.label),
    usdCents: toBigInt(o.usd_cents, "entry.usd_cents"),
    destination: normalizeDestination(o.destination),
    deadline: toNumber(o.deadline, "entry.deadline"),
    status: normEnum(o.status, ENTRY_STATUSES, "EntryStatus"),
    stroops: toBigInt(o.stroops, "entry.stroops"),
    claimedAt: toNumber(pick(o, "claimed_at", "claimedAt") ?? 0, "entry.claimed_at"),
    claimTo:
      pick(o, "claim_to", "claimTo") === undefined || pick(o, "claim_to", "claimTo") === null
        ? null
        : String(pick(o, "claim_to", "claimTo")),
  };
}

/** On-chain `Run.receipt` is `Vec<Receipt>`: one receipt per payment round (empty before the first pay). A single legacy value is also accepted. */
function normalizeReceipts(v: unknown): Receipt[] {
  if (v === undefined || v === null) return [];
  if (Array.isArray(v)) return v.map(normalizeReceipt);
  return [normalizeReceipt(v)];
}

export function normalizeRun(v: unknown): Run {
  const o = v as Record<string, unknown>;
  if (!o || typeof o !== "object") throw new Error("Unexpected Run value");
  const entriesRaw = (o.entries as unknown[]) ?? [];
  const receipts = normalizeReceipts(o.receipt);
  return {
    id: toBigInt(o.id, "run.id"),
    organizer: String(o.organizer),
    name: String(o.name),
    createdAt: toNumber(pick(o, "created_at", "createdAt"), "run.created_at"),
    totalUsdCents: toBigInt(pick(o, "total_usd_cents", "totalUsdCents"), "run.total_usd_cents"),
    status: normEnum(o.status, RUN_STATUSES, "RunStatus"),
    entries: entriesRaw.map((entry, i) => normalizeEntry(entry, i)),
    receipts,
    receipt: receipts.length > 0 ? receipts[receipts.length - 1] : null,
    refusals: ((o.refusals as unknown[]) ?? []).map(normalizeRefusal),
  };
}

export function normalizeConfig(v: unknown): Config {
  const o = v as Record<string, unknown>;
  return {
    admin: String(o.admin),
    reflector: String(o.reflector),
    redstone: String(o.redstone),
    xlmSac: String(pick(o, "xlm_sac", "xlmSac")),
    reflectorMaxAge: toNumber(pick(o, "reflector_max_age", "reflectorMaxAge"), "config.reflector_max_age"),
    redstoneMaxAge: toNumber(pick(o, "redstone_max_age", "redstoneMaxAge"), "config.redstone_max_age"),
    maxDivergenceBps: toNumber(pick(o, "max_divergence_bps", "maxDivergenceBps"), "config.max_divergence_bps"),
    nextRunId: toBigInt(pick(o, "next_run_id", "nextRunId"), "config.next_run_id"),
  };
}

function normalizeRateQuote(v: unknown): RateQuote {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || typeof o.tag !== "string") {
    throw new Error(`Unexpected RateQuote encoding: ${JSON.stringify(v)}`);
  }
  const values = Array.isArray(o.values) ? (o.values as unknown[]) : [];
  const tag = o.tag.replace(/[_\-\s]/g, "").toLowerCase();
  if (tag === "fresh") return { status: "fresh", proof: normalizeRateProof(values[0]) };
  if (tag === "refused") return { status: "refused", refusal: normalizeRefusal(values[0]) };
  throw new Error(`Unknown RateQuote variant: ${o.tag}`);
}

function normalizePayOutcome(v: unknown): PayOutcome {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || typeof o.tag !== "string") {
    throw new Error(`Unexpected PayOutcome encoding: ${JSON.stringify(v)}`);
  }
  const values = Array.isArray(o.values) ? (o.values as unknown[]) : [];
  const tag = o.tag.replace(/[_\-\s]/g, "").toLowerCase();
  if (tag === "paid") return { status: "paid", receipt: normalizeReceipt(values[0]) };
  if (tag === "refused") return { status: "refused", refusal: normalizeRefusal(values[0]) };
  throw new Error(`Unknown PayOutcome variant: ${o.tag}`);
}

export function encodeDestination(destination: Destination): Record<string, unknown> {
  switch (destination.kind) {
    case "wallet":
      return { tag: "Wallet", values: [destination.address] };
    case "muxed":
      return { tag: "Muxed", values: [destination.address, BigInt(destination.id)] };
    case "claim": {
      const bytes = hexToBytes(destination.pubkeyHex, 32);
      return { tag: "Claim", values: [Buffer.from(bytes)] };
    }
    default:
      throw new Error(`Unknown destination kind: ${(destination as { kind?: string }).kind}`);
  }
}

export function encodeNewEntry(entry: NewEntry): Record<string, unknown> {
  const deadline = entry.deadline ?? 0;
  if (!Number.isInteger(deadline) || deadline < 0) {
    throw new Error(`entry deadline must be a non-negative integer number of seconds (got ${entry.deadline})`);
  }
  if (entry.deadline !== undefined && deadline === 0 && entry.destination.kind === "claim") {
    throw new Error("claim entries need a positive deadline");
  }
  return {
    label: entry.label,
    usd_cents: BigInt(entry.usdCents),
    destination: encodeDestination(entry.destination),
    deadline: BigInt(deadline),
  };
}

export function txHashOf(sent: any): string | null {
  const candidates = [
    sent?.sendTransactionResponse?.hash,
    sent?.getTransactionResponse?.txHash,
    typeof sent?.assembled?.signed?.hash === "function" ? bytesToHex(sent.assembled.signed.hash()) : undefined,
    typeof sent?.assembled?.built?.hash === "function" ? bytesToHex(sent.assembled.built.hash()) : undefined,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.length > 0) return c;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Client facade
// ---------------------------------------------------------------------------

const RESEND_DELAY_MS = 5_000;

/**
 * The most we offer for a place in a ledger: 0.15 XLM. When ledgers are full the network takes the best
 * offers and everyone pays what the lowest of them offered; otherwise the price is the minimum, 0.00001.
 * A save that offered the minimum was never taken while testnet's ledgers were full (28 December 2026).
 */
const MAX_INCLUSION_FEE_STROOPS = "1500000";

/** The network included the transaction and it failed, so nothing it did was kept. */
export class TransactionFailedError extends Error {
  constructor(readonly txHash: string) {
    super(`Transaction ${txHash} failed on-chain; nothing was changed`);
    this.name = "TransactionFailedError";
  }
}

/** The contract itself stopped a call. The network answered; this isn't a connection problem. */
export class ContractRefusedError extends Error {
  constructor(readonly detail: string) {
    super("The contract stopped this call");
    this.name = "ContractRefusedError";
  }
}

/**
 * True only when a transaction certainly had no effect: it failed on-chain (for
 * example a price moved between simulation and execution), or the network refused
 * it (another transaction from the same account was already waiting).
 */
export function wasNotApplied(error: unknown): boolean {
  if (error instanceof TransactionFailedError) return true;
  return error instanceof SentTransaction.Errors.SendFailed && !error.message.includes("DUPLICATE");
}

/**
 * Repeat a network step that changes nothing, waiting longer each time. Note that the
 * Stellar SDK reports any failed account lookup, including a dropped connection, as
 * "Account not found".
 */
export async function retryRead<T>(step: () => Promise<T>, delaysMs: readonly number[] = [400, 1_000, 2_500]): Promise<T> {
  for (const delay of delaysMs) {
    try {
      return await step();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return step();
}

interface ClaimParams {
  runId: bigint;
  entryIndex: number;
  destination: string;
  /** The one-time key's signature over this run, this prize and this destination. */
  signature: Uint8Array;
}

const claimCall = (gen: any, p: ClaimParams): Promise<any> =>
  gen.claim({ run_id: BigInt(p.runId), entry_index: p.entryIndex, destination: p.destination, signature: Buffer.from(p.signature) }, { fee: MAX_INCLUSION_FEE_STROOPS });

type Expectation = Pick<ExpectedCall, "maxStroops" | "refused" | "claim">;

export class PurseClient {
  readonly contractId: string;
  readonly config: { rpcUrl: string; networkPassphrase: string; horizonUrl: string; reflector: string; redstone: string; xlmSac: string };

  private readonly options: PurseClientOptions;
  private readonly gen: any;
  private readonly resendRejected: boolean;

  constructor(opts: PurseClientOptions = {}) {
    this.options = opts;
    this.resendRejected = opts.resendRejected ?? false;
    const contractId = opts.contractId ?? deploymentJson.contractId;
    if (!contractId) {
      throw new Error(
        "PurseClient: no contractId configured (deployments/testnet.json has contractId: null; run scripts/deploy.mjs or pass opts.contractId)",
      );
    }
    this.contractId = contractId;
    const rpcUrl = opts.rpcUrl ?? deploymentJson.rpcUrl;
    const networkPassphrase = opts.networkPassphrase ?? deploymentJson.networkPassphrase;
    const horizonUrl = opts.horizonUrl ?? deploymentJson.horizonUrl;
    this.config = {
      rpcUrl,
      networkPassphrase,
      horizonUrl,
      reflector: deploymentJson.reflector,
      redstone: deploymentJson.redstone,
      xlmSac: deploymentJson.xlmSac,
    };
    this.gen = new GeneratedClient({ contractId, rpcUrl, networkPassphrase } as any);
  }

  /**
   * Where a call about this run goes. A client for the app's own contract also reaches
   * runs kept by earlier ones; a client given some other contract stays with it.
   */
  private contractFor(runId?: bigint): string {
    if (runId === undefined || !purseContracts.some((c) => c.contractId === this.contractId)) return this.contractId;
    return contractForRun(runId).contractId;
  }

  private reader(runId: bigint): any {
    const contractId = this.contractFor(runId);
    if (contractId === this.contractId) return this.gen;
    return new GeneratedClient({ contractId, rpcUrl: this.config.rpcUrl, networkPassphrase: this.config.networkPassphrase } as any);
  }

  private genForSigner(publicKey: string, runId: bigint | undefined, expect: Expectation): any {
    if (!this.options.signTransaction) {
      throw new Error("PurseClient: signTransaction option is required for signing methods");
    }
    const signer = async (
      xdr: string,
      signOpts?: { address?: string; networkPassphrase?: string },
    ): Promise<{ signedTxXdr: string }> => {
      assertExpectedAuthorization(xdr, {
        contractId: this.contractFor(runId),
        organizer: publicKey,
        xlmSac: this.config.xlmSac,
        networkPassphrase: this.config.networkPassphrase,
        ...expect,
      });
      const res = await this.options.signTransaction!(xdr, {
        address: signOpts?.address ?? publicKey,
        networkPassphrase: signOpts?.networkPassphrase ?? this.config.networkPassphrase,
      });
      if (!res || typeof res.signedTxXdr !== "string") {
        throw new Error("PurseClient: signTransaction callback returned no signedTxXdr");
      }
      return { signedTxXdr: res.signedTxXdr };
    };
    const gen: any = new GeneratedClient({
      contractId: this.contractFor(runId),
      rpcUrl: this.config.rpcUrl,
      networkPassphrase: this.config.networkPassphrase,
      publicKey,
      signTransaction: signer,
    } as any);
    const options = { fee: MAX_INCLUSION_FEE_STROOPS, timeoutInSeconds: this.options.timeoutInSeconds ?? 300 };
    return new Proxy(gen, {
      get: (target, name) => (typeof target[name] === "function" ? (args: unknown) => target[name](args, options) : target[name]),
    });
  }

  private async read<T>(call: () => Promise<any>): Promise<T> {
    const tx = await retryRead(call);
    if (tx && tx.result !== undefined) return tx.result as T;
    if (tx && typeof tx.simulate === "function") {
      const res = await tx.simulate();
      return res.result as T;
    }
    throw new Error("PurseClient: contract read produced no result");
  }

  /**
   * Build, sign, send and wait. With `resendRejected`, a transaction the network
   * certainly did not apply is rebuilt and sent again, up to three tries in all. An
   * unknown outcome (a timeout) is never sent again.
   */
  private async submit<T>(
    publicKey: string,
    call: (gen: any) => Promise<any>,
    runId?: bigint,
    /** What the signing check should expect. The call may still fill it in. */
    expect: Expectation = {},
  ): Promise<{ result: T; txHash: string }> {
    const gen = this.genForSigner(publicKey, runId, expect);
    const tries = this.resendRejected ? 3 : 1;
    for (let attempt = 1; ; attempt++) {
      // Building only loads the account and simulates, so it is always safe to repeat.
      const tx = await retryRead(() => call(gen));
      try {
        const sent = await tx.signAndSend();
        const txHash = txHashOf(sent);
        if (!txHash) throw new Error("PurseClient: transaction sent but no tx hash was returned");
        if (sent.getTransactionResponse?.status === "FAILED") throw new TransactionFailedError(txHash);
        return { result: sent.result as T, txHash };
      } catch (e) {
        if (attempt >= tries || !wasNotApplied(e)) throw e;
        await new Promise((resolve) => setTimeout(resolve, RESEND_DELAY_MS)); // next ledger
      }
    }
  }

  async getConfig(): Promise<Config> {
    const raw = await this.read<any>(() => this.gen.get_config());
    return normalizeConfig(raw);
  }

  async getRun(runId: bigint): Promise<Run | null> {
    const raw = await this.read<any>(() => this.reader(BigInt(runId)).get_run({ run_id: BigInt(runId) }));
    if (raw === undefined || raw === null) return null;
    return normalizeRun(raw);
  }

  /** Size of the run's record on the network. A run is one ledger entry with a hard limit, and a claim adds to it. */
  async getRunBytes(runId: bigint): Promise<number> {
    const contractId = this.contractFor(runId);
    const { val } = await retryRead(() => new rpc.Server(this.config.rpcUrl).getContractData(contractId, runStorageKey(runId), rpc.Durability.Persistent));
    return val.toXdr().length;
  }

  async getRate(): Promise<RateQuote> {
    const raw = await this.read<any>(() => this.gen.get_rate());
    return normalizeRateQuote(raw);
  }

  async createRun(params: {
    organizer: string;
    name: string;
    entries: NewEntry[];
  }): Promise<{ runId: bigint; txHash: string }> {
    const entries = params.entries.map(encodeNewEntry);
    const { result, txHash } = await this.submit<any>(params.organizer, async (gen) => {
      const tx = await gen.create_run({ organizer: params.organizer, name: params.name, entries });
      if (tx.simulation?.transactionData) allowNextRunNumbers(tx.simulation.transactionData, this.contractId);
      return tx;
    });
    return { runId: toBigInt(result, "created run id"), txHash };
  }

  async payRun(params: {
    organizer: string;
    runId: bigint;
    entryIndices: number[];
    /** Don't sign if the payment comes out above this. The price may have moved since it was shown. */
    maxStroops?: bigint;
  }): Promise<{ outcome: PayOutcome; txHash: string }> {
    const payment: Expectation = { maxStroops: params.maxStroops };
    const { result, txHash } = await this.submit<any>(
      params.organizer,
      async (gen) => {
        const tx = await gen.pay_run({ run_id: BigInt(params.runId), entry_indices: params.entryIndices.map((i) => Number(i)) });
        payment.refused = normalizePayOutcome(tx.result).status === "refused";
        return tx;
      },
      BigInt(params.runId),
      payment,
    );
    return { outcome: normalizePayOutcome(result), txHash };
  }

  async reclaim(params: {
    organizer: string;
    runId: bigint;
    entryIndex: number;
  }): Promise<{ stroops: bigint; txHash: string }> {
    const { result, txHash } = await this.submit<any>(params.organizer, (gen) =>
      gen.reclaim({ run_id: BigInt(params.runId), entry_index: Number(params.entryIndex) }),
      BigInt(params.runId),
    );
    return { stroops: toBigInt(result, "reclaimed stroops"), txHash };
  }

  /**
   * Claim a prize into a wallet its owner already has. The wallet is both the destination and the
   * transaction's source, so one signature covers the contract's check and the network fee.
   * (A winner without a wallet claims with a passkey, through Smart Account Kit and the relayer.)
   */
  async claim(params: ClaimParams): Promise<{ stroops: bigint; txHash: string }> {
    const { result, txHash } = await this.submit<any>(params.destination, (gen) => claimCall(gen, params), BigInt(params.runId), {
      claim: { runId: BigInt(params.runId), entryIndex: params.entryIndex },
    });
    return { stroops: toBigInt(result, "claimed stroops"), txHash };
  }

  /** The most a claim into this wallet can cost, in stroops. Simulates it, so a claim that can't work fails here. */
  async claimFee(params: ClaimParams): Promise<bigint> {
    const tx = await this.simulate(params.runId, params.destination, (gen) => claimCall(gen, params));
    return BigInt(tx.built.fee);
  }

  /** What the contract would answer to this claim right now. Signs and sends nothing. */
  async tryClaim(params: ClaimParams): Promise<bigint> {
    return toBigInt((await this.simulate(params.runId, params.destination, (gen) => claimCall(gen, params))).result, "claimed stroops");
  }

  /** What the contract would answer to this payment right now. Signs and sends nothing. */
  async tryPay(params: { organizer: string; runId: bigint; entryIndices: number[] }): Promise<PayOutcome> {
    return normalizePayOutcome((await this.simulate(params.runId, params.organizer, (gen) => gen.pay_run({ run_id: params.runId, entry_indices: params.entryIndices }))).result);
  }

  /** Run a call on the network without sending it. Throws ContractRefusedError when the contract stops it. */
  private async simulate(runId: bigint, publicKey: string, call: (gen: any) => Promise<any>): Promise<any> {
    const gen = new GeneratedClient({ contractId: this.contractFor(runId), rpcUrl: this.config.rpcUrl, networkPassphrase: this.config.networkPassphrase, publicKey } as any);
    const tx = await retryRead(() => call(gen));
    if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) throw new ContractRefusedError(tx.simulation.error);
    return tx;
  }

  /**
   * Organizer-only: replace the destination of a Pending entry (for example a
   * fixed address for an exchange-blocked winner) before paying it in a later
   * round. Wallet/muxed destinations need deadline 0 (the default); claim
   * destinations need a deadline in the future.
   */
  async setDestination(params: {
    organizer: string;
    runId: bigint;
    entryIndex: number;
    destination: Destination;
    deadline?: number;
  }): Promise<{ txHash: string }> {
    const deadline = params.deadline ?? 0;
    if (!Number.isInteger(deadline) || deadline < 0) {
      throw new Error(`deadline must be a non-negative integer number of seconds (got ${params.deadline})`);
    }
    if (params.destination.kind === "claim" && deadline === 0) {
      throw new Error("claim destinations need a positive deadline");
    }
    if (params.destination.kind !== "claim" && deadline !== 0) {
      throw new Error("wallet and muxed destinations must use deadline 0");
    }
    const destination = encodeDestination(params.destination);
    const { txHash } = await this.submit<null>(params.organizer, (gen) =>
      gen.set_destination({
        run_id: BigInt(params.runId),
        entry_index: Number(params.entryIndex),
        destination,
        deadline: BigInt(deadline),
      }),
      BigInt(params.runId),
    );
    return { txHash };
  }

  /** Admin-only limit update. */
  async setLimits(params: {
    admin: string;
    reflectorMaxAge: number;
    redstoneMaxAge: number;
    maxDivergenceBps: number;
  }): Promise<{ txHash: string }> {
    const { txHash } = await this.submit<null>(params.admin, (gen) =>
      gen.set_limits({
        reflector_max_age: BigInt(params.reflectorMaxAge),
        redstone_max_age: BigInt(params.redstoneMaxAge),
        max_divergence_bps: params.maxDivergenceBps,
      }),
    );
    return { txHash };
  }
}
