import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W",
  }
} as const


export interface Run {
  created_at: u64;
  entries: Array<Entry>;
  id: u64;
  name: string;
  organizer: string;
  receipt: Array<Receipt>;
  refusals: Array<Refusal>;
  status: RunStatus;
  total_usd_cents: i128;
}


export interface Entry {
  claim_to: Option<string>;
  claimed_at: u64;
  deadline: u64;
  destination: EntryDestination;
  label: string;
  status: EntryStatus;
  stroops: i128;
  usd_cents: i128;
}


export interface Config {
  admin: string;
  max_divergence_bps: u32;
  next_run_id: u64;
  redstone: string;
  redstone_max_age: u64;
  reflector: string;
  reflector_max_age: u64;
  xlm_sac: string;
}


export interface Receipt {
  paid_stroops: i128;
  paid_usd_cents: i128;
  payouts: Array<PayoutProof>;
  rate: RateProof;
}


export interface Refusal {
  divergence_bps: u32;
  max_divergence_bps: u32;
  observed_at: u64;
  reason: RefusalReason;
  redstone_max_age: u64;
  redstone_price: i128;
  redstone_ts: u64;
  reflector_max_age: u64;
  reflector_price: i128;
  reflector_ts: u64;
}


export interface NewEntry {
  deadline: u64;
  destination: EntryDestination;
  label: string;
  usd_cents: i128;
}


export interface RateProof {
  divergence_bps: u32;
  max_divergence_bps: u32;
  median_price: i128;
  observed_at: u64;
  redstone: string;
  redstone_max_age: u64;
  redstone_price: i128;
  redstone_ts: u64;
  reflector: string;
  reflector_max_age: u64;
  reflector_price: i128;
  reflector_ts: u64;
}

export type RateQuote = {tag: "Fresh", values: readonly [RateProof]} | {tag: "Refused", values: readonly [Refusal]};

export type RunStatus = {tag: "Created", values: void} | {tag: "Paid", values: void};

export type PayOutcome = {tag: "Paid", values: readonly [Receipt]} | {tag: "Refused", values: readonly [Refusal]};

export type EntryStatus = {tag: "Pending", values: void} | {tag: "Paid", values: void} | {tag: "Held", values: void} | {tag: "Claimed", values: void} | {tag: "Reclaimed", values: void};


export interface PayoutProof {
  entry_index: u32;
  status: EntryStatus;
  stroops: i128;
  usd_cents: i128;
}







export type RefusalReason = {tag: "ReflectorUnavailable", values: void} | {tag: "RedstoneUnavailable", values: void} | {tag: "ReflectorFuture", values: void} | {tag: "RedstoneFuture", values: void} | {tag: "ReflectorStale", values: void} | {tag: "RedstoneStale", values: void} | {tag: "Divergent", values: void};


export type EntryDestination = {tag: "Wallet", values: readonly [string]} | {tag: "Muxed", values: readonly [string, u64]} | {tag: "Claim", values: readonly [Buffer]};

export interface Client {
  /**
   * Construct and simulate a claim transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  claim: ({run_id, entry_index, destination, signature}: {run_id: u64, entry_index: u32, destination: string, signature: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a get_run transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_run: ({run_id}: {run_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Run>>>

  /**
   * Construct and simulate a pay_run transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  pay_run: ({run_id, entry_indices}: {run_id: u64, entry_indices: Array<u32>}, options?: MethodOptions) => Promise<AssembledTransaction<PayOutcome>>

  /**
   * Construct and simulate a reclaim transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  reclaim: ({run_id, entry_index}: {run_id: u64, entry_index: u32}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a get_rate transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_rate: (options?: MethodOptions) => Promise<AssembledTransaction<RateQuote>>

  /**
   * Construct and simulate a get_entry transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_entry: ({run_id, entry_index}: {run_id: u64, entry_index: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Entry>>>

  /**
   * Construct and simulate a create_run transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  create_run: ({organizer, name, entries}: {organizer: string, name: string, entries: Array<NewEntry>}, options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a get_config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_config: (options?: MethodOptions) => Promise<AssembledTransaction<Config>>

  /**
   * Construct and simulate a set_limits transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_limits: ({reflector_max_age, redstone_max_age, max_divergence_bps}: {reflector_max_age: u64, redstone_max_age: u64, max_divergence_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a set_destination transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Organizer fixes the destination of a still-Pending entry (e.g. a memo-blocked
   * winner whose address was corrected). Same deadline rules as `create_run`.
   */
  set_destination: ({run_id, entry_index, destination, deadline}: {run_id: u64, entry_index: u32, destination: EntryDestination, deadline: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin, reflector, redstone, xlm_sac, first_run_id}: {admin: string, reflector: string, redstone: string, xlm_sac: string, first_run_id: u64},
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy({admin, reflector, redstone, xlm_sac, first_run_id}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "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",
        "AAAAAgAAAAAAAAAAAAAACVJ1blN0YXR1cwAAAAAAAAIAAAAAAAAAAAAAAAdDcmVhdGVkAAAAAAAAAAAAAAAABFBhaWQ=",
        "AAAAAgAAAAAAAAAAAAAAClBheU91dGNvbWUAAAAAAAIAAAABAAAAAAAAAARQYWlkAAAAAQAAB9AAAAAHUmVjZWlwdAAAAAABAAAAAAAAAAdSZWZ1c2VkAAAAAAEAAAfQAAAAB1JlZnVzYWwA",
        "AAAAAgAAAAAAAAAAAAAAC0VudHJ5U3RhdHVzAAAAAAUAAAAAAAAAAAAAAAdQZW5kaW5nAAAAAAAAAAAAAAAABFBhaWQAAAAAAAAAAAAAAARIZWxkAAAAAAAAAAAAAAAHQ2xhaW1lZAAAAAAAAAAAAAAAAAlSZWNsYWltZWQAAAA=",
        "AAAAAQAAAAAAAAAAAAAAC1BheW91dFByb29mAAAAAAQAAAAAAAAAC2VudHJ5X2luZGV4AAAAAAQAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAtFbnRyeVN0YXR1cwAAAAAAAAAAB3N0cm9vcHMAAAAACwAAAAAAAAAJdXNkX2NlbnRzAAAAAAAACw==",
        "AAAABQAAAAAAAAAAAAAAC0xpbWl0c0V2ZW50AAAAAAEAAAAGbGltaXRzAAAAAAADAAAAAAAAABFyZWZsZWN0b3JfbWF4X2FnZQAAAAAAAAYAAAAAAAAAAAAAABByZWRzdG9uZV9tYXhfYWdlAAAABgAAAAAAAAAAAAAAEm1heF9kaXZlcmdlbmNlX2JwcwAAAAAABAAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAADENsYWltZWRFdmVudAAAAAEAAAAHY2xhaW1lZAAAAAAEAAAAAAAAAAZydW5faWQAAAAAAAYAAAABAAAAAAAAAAtlbnRyeV9pbmRleAAAAAAEAAAAAQAAAAAAAAALZGVzdGluYXRpb24AAAAAEwAAAAAAAAAAAAAAB3N0cm9vcHMAAAAACwAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAADENyZWF0ZWRFdmVudAAAAAEAAAAHY3JlYXRlZAAAAAAFAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAACW9yZ2FuaXplcgAAAAAAABMAAAAAAAAAAAAAAARuYW1lAAAAEAAAAAAAAAAAAAAAD3RvdGFsX3VzZF9jZW50cwAAAAALAAAAAAAAAAAAAAALZW50cnlfY291bnQAAAAABAAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAADERlc3RTZXRFdmVudAAAAAEAAAAHZGVzdHNldAAAAAAEAAAAAAAAAAZydW5faWQAAAAAAAYAAAABAAAAAAAAAAtlbnRyeV9pbmRleAAAAAAEAAAAAQAAAAAAAAALZGVzdGluYXRpb24AAAAH0AAAABBFbnRyeURlc3RpbmF0aW9uAAAAAAAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAAE=",
        "AAAABQAAAAAAAAAAAAAADFJlY2VpcHRFdmVudAAAAAEAAAAHcmVjZWlwdAAAAAACAAAAAAAAAAZydW5faWQAAAAAAAYAAAABAAAAAAAAAAdyZWNlaXB0AAAAB9AAAAAHUmVjZWlwdAAAAAAAAAAAAA==",
        "AAAABQAAAAAAAAAAAAAADFJlZnVzZWRFdmVudAAAAAEAAAAHcmVmdXNlZAAAAAACAAAAAAAAAAZydW5faWQAAAAAAAYAAAABAAAAAAAAAAdyZWZ1c2FsAAAAB9AAAAAHUmVmdXNhbAAAAAAAAAAAAA==",
        "AAAAAgAAAAAAAAAAAAAADVJlZnVzYWxSZWFzb24AAAAAAAAHAAAAAAAAAAAAAAAUUmVmbGVjdG9yVW5hdmFpbGFibGUAAAAAAAAAAAAAABNSZWRzdG9uZVVuYXZhaWxhYmxlAAAAAAAAAAAAAAAAD1JlZmxlY3RvckZ1dHVyZQAAAAAAAAAAAAAAAA5SZWRzdG9uZUZ1dHVyZQAAAAAAAAAAAAAAAAAOUmVmbGVjdG9yU3RhbGUAAAAAAAAAAAAAAAAADVJlZHN0b25lU3RhbGUAAAAAAAAAAAAAAAAAAAlEaXZlcmdlbnQAAAA=",
        "AAAABQAAAAAAAAAAAAAADlJlY2xhaW1lZEV2ZW50AAAAAAABAAAACXJlY2xhaW1lZAAAAAAAAAQAAAAAAAAABnJ1bl9pZAAAAAAABgAAAAEAAAAAAAAAC2VudHJ5X2luZGV4AAAAAAQAAAABAAAAAAAAAAlvcmdhbml6ZXIAAAAAAAATAAAAAAAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAAAAAAE=",
        "AAAAAgAAAAAAAAAAAAAAEEVudHJ5RGVzdGluYXRpb24AAAADAAAAAQAAAAAAAAAGV2FsbGV0AAAAAAABAAAAEwAAAAEAAAAAAAAABU11eGVkAAAAAAAAAgAAABMAAAAGAAAAAQAAAAAAAAAFQ2xhaW0AAAAAAAABAAAD7gAAACA=",
        "AAAAAAAAAAAAAAAFY2xhaW0AAAAAAAAEAAAAAAAAAAZydW5faWQAAAAAAAYAAAAAAAAAC2VudHJ5X2luZGV4AAAAAAQAAAAAAAAAC2Rlc3RpbmF0aW9uAAAAABMAAAAAAAAACXNpZ25hdHVyZQAAAAAAA+4AAABAAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAHZ2V0X3J1bgAAAAABAAAAAAAAAAZydW5faWQAAAAAAAYAAAABAAAD6AAAB9AAAAADUnVuAA==",
        "AAAAAAAAAAAAAAAHcGF5X3J1bgAAAAACAAAAAAAAAAZydW5faWQAAAAAAAYAAAAAAAAADWVudHJ5X2luZGljZXMAAAAAAAPqAAAABAAAAAEAAAfQAAAAClBheU91dGNvbWUAAA==",
        "AAAAAAAAAAAAAAAHcmVjbGFpbQAAAAACAAAAAAAAAAZydW5faWQAAAAAAAYAAAAAAAAAC2VudHJ5X2luZGV4AAAAAAQAAAABAAAACw==",
        "AAAAAAAAAAAAAAAIZ2V0X3JhdGUAAAAAAAAAAQAAB9AAAAAJUmF0ZVF1b3RlAAAA",
        "AAAAAAAAAAAAAAAJZ2V0X2VudHJ5AAAAAAAAAgAAAAAAAAAGcnVuX2lkAAAAAAAGAAAAAAAAAAtlbnRyeV9pbmRleAAAAAAEAAAAAQAAA+gAAAfQAAAABUVudHJ5AAAA",
        "AAAAAAAAAAAAAAAKY3JlYXRlX3J1bgAAAAAAAwAAAAAAAAAJb3JnYW5pemVyAAAAAAAAEwAAAAAAAAAEbmFtZQAAABAAAAAAAAAAB2VudHJpZXMAAAAD6gAAB9AAAAAITmV3RW50cnkAAAABAAAABg==",
        "AAAAAAAAAAAAAAAKZ2V0X2NvbmZpZwAAAAAAAAAAAAEAAAfQAAAABkNvbmZpZwAA",
        "AAAAAAAAAAAAAAAKc2V0X2xpbWl0cwAAAAAAAwAAAAAAAAARcmVmbGVjdG9yX21heF9hZ2UAAAAAAAAGAAAAAAAAABByZWRzdG9uZV9tYXhfYWdlAAAABgAAAAAAAAASbWF4X2RpdmVyZ2VuY2VfYnBzAAAAAAAEAAAAAA==",
        "AAAAAAAAAJJgZmlyc3RfcnVuX2lkYCBsZXRzIGEgcmVwbGFjZW1lbnQgY29udHJhY3QgbnVtYmVyIGl0cyBydW5zIGFmdGVyIHRoZSBvbGQgb25lJ3MsIHNvCmEgcmVjZWlwdCBsaW5rIGxpa2UgYC9yLzRgIG5ldmVyIGNvbWVzIHRvIG1lYW4gYSBkaWZmZXJlbnQgcnVuLgAAAAAADV9fY29uc3RydWN0b3IAAAAAAAAFAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAACXJlZmxlY3RvcgAAAAAAABMAAAAAAAAACHJlZHN0b25lAAAAEwAAAAAAAAAHeGxtX3NhYwAAAAATAAAAAAAAAAxmaXJzdF9ydW5faWQAAAAGAAAAAA==",
        "AAAAAAAAAJdPcmdhbml6ZXIgZml4ZXMgdGhlIGRlc3RpbmF0aW9uIG9mIGEgc3RpbGwtUGVuZGluZyBlbnRyeSAoZS5nLiBhIG1lbW8tYmxvY2tlZAp3aW5uZXIgd2hvc2UgYWRkcmVzcyB3YXMgY29ycmVjdGVkKS4gU2FtZSBkZWFkbGluZSBydWxlcyBhcyBgY3JlYXRlX3J1bmAuAAAAAA9zZXRfZGVzdGluYXRpb24AAAAABAAAAAAAAAAGcnVuX2lkAAAAAAAGAAAAAAAAAAtlbnRyeV9pbmRleAAAAAAEAAAAAAAAAAtkZXN0aW5hdGlvbgAAAAfQAAAAEEVudHJ5RGVzdGluYXRpb24AAAAAAAAACGRlYWRsaW5lAAAABgAAAAA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    claim: this.txFromJSON<i128>,
        get_run: this.txFromJSON<Option<Run>>,
        pay_run: this.txFromJSON<PayOutcome>,
        reclaim: this.txFromJSON<i128>,
        get_rate: this.txFromJSON<RateQuote>,
        get_entry: this.txFromJSON<Option<Entry>>,
        create_run: this.txFromJSON<u64>,
        get_config: this.txFromJSON<Config>,
        set_limits: this.txFromJSON<null>,
        set_destination: this.txFromJSON<null>
  }
}