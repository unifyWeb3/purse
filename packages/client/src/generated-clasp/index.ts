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
    contractId: "CBO6JD346GNK2WRCFX75RLFWN6ATOXWSL5WXTJ5S46FKETWJBL3F34FC",
  }
} as const


export interface Lock {
  /**
 * Until then the sponsor can't take the money back.
 */
decide_by: u64;
  /**
 * XLM held for this lock, in stroops.
 */
held: i128;
  id: u64;
  judges: Array<Judge>;
  locked_at: u64;
  name: string;
  needed: u32;
  promised_cents: i128;
  sponsor: string;
  state: State;
  votes: Array<Vote>;
}


/**
 * A judge's latest word: the list they signed, and when.
 */
export interface Vote {
  at: u64;
  judge: u32;
  list: Buffer;
  /**
 * Counts up for each judge, so an older signature can't be played back over a newer one.
 */
turn: u32;
}


export interface Judge {
  /**
 * The passkey's public key: an uncompressed P-256 point.
 */
key: Buffer;
  name: string;
}


export interface Ready {
  /**
 * What the list pays, against the lock's promise.
 */
cents: i128;
  /**
 * When the sponsor may take the money back if nobody was paid.
 */
free_after: u64;
  held: i128;
  list: Buffer;
  needed: u32;
  signed: u32;
  /**
 * XLM it takes at this moment's rate; 0 when Purse trusts no price right now.
 */
stroops: i128;
}

export type State = {tag: "Locked", values: void} | {tag: "Paid", values: readonly [u64]} | {tag: "Returned", values: void};

export type Opened = {tag: "Paid", values: readonly [u64]} | {tag: "Refused", values: readonly [u64]};






export interface NewEntry {
  deadline: u64;
  destination: EntryDestination;
  label: string;
  usd_cents: i128;
}

export type EntryDestination = {tag: "Wallet", values: readonly [string]} | {tag: "Muxed", values: readonly [string, u64]} | {tag: "Claim", values: readonly [Buffer]};


/**
 * What a browser hands back when somebody approves with their fingerprint, face or screen lock.
 */
export interface Assertion {
  authenticator_data: Buffer;
  client_data: Buffer;
  /**
 * r and s, with s in the lower half.
 */
signature: Buffer;
}

export interface Client {
  /**
   * Construct and simulate a add transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Anyone can add XLM, for example when its price has fallen.
   */
  add: ({from, id, stroops}: {from: string, id: u64, stroops: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a lock transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Lock prize money. The amount must cover the promised dollars at this moment's rate, so a
   * promise that isn't funded can't be shown as one.
   */
  lock: ({sponsor, name, promised_cents, judges, needed, decide_by, stroops}: {sponsor: string, name: string, promised_cents: i128, judges: Array<Judge>, needed: u32, decide_by: u64, stroops: i128}, options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a open transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pay the winners the judges signed. Anyone can call it, so once enough judges have signed,
   * nobody has to be asked. It all happens in this transaction, or nothing does.
   */
  open: ({id, winners}: {id: u64, winners: Array<NewEntry>}, options?: MethodOptions) => Promise<AssembledTransaction<Opened>>

  /**
   * Construct and simulate a sign transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Record a judge's signature. Anyone can deliver it: the passkey is what counts. A judge can
   * change their mind until the money has moved, and only their newest signature counts.
   */
  sign: ({id, judge, list, turn, assertion}: {id: u64, judge: u32, list: Buffer, turn: u32, assertion: Assertion}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a ready transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Everything `open` would ask about this list, without doing it.
   */
  ready: ({id, winners}: {id: u64, winners: Array<NewEntry>}, options?: MethodOptions) => Promise<AssembledTransaction<Ready>>

  /**
   * Construct and simulate a get_lock transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_lock: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Lock>>>

  /**
   * Construct and simulate a challenge transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * What a judge's passkey signs.
   */
  challenge: ({id, judge, list, turn}: {id: u64, judge: u32, list: Buffer, turn: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Buffer>>

  /**
   * Construct and simulate a give_back transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Give the sponsor what isn't owed to a winner: the rest after a payment, or everything when the
   * deadline passed without one. Anyone can call it, and it can only go to the sponsor.
   */
  give_back: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a list_hash transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * What a list of winners is called when judges sign it. It names this contract and this lock, so
   * a signature is worth nothing anywhere else.
   */
  list_hash: ({id, winners}: {id: u64, winners: Array<NewEntry>}, options?: MethodOptions) => Promise<AssembledTransaction<Buffer>>

  /**
   * Construct and simulate a unclaimed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * A prize nobody claimed before its deadline comes back here, for `give_back`.
   */
  unclaimed: ({id, winner}: {id: u64, winner: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {purse, xlm}: {purse: string, xlm: string},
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
    return ContractClient.deploy({purse, xlm}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAABExvY2sAAAALAAAAMVVudGlsIHRoZW4gdGhlIHNwb25zb3IgY2FuJ3QgdGFrZSB0aGUgbW9uZXkgYmFjay4AAAAAAAAJZGVjaWRlX2J5AAAAAAAABgAAACNYTE0gaGVsZCBmb3IgdGhpcyBsb2NrLCBpbiBzdHJvb3BzLgAAAAAEaGVsZAAAAAsAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZqdWRnZXMAAAAAA+oAAAfQAAAABUp1ZGdlAAAAAAAAAAAAAAlsb2NrZWRfYXQAAAAAAAAGAAAAAAAAAARuYW1lAAAAEAAAAAAAAAAGbmVlZGVkAAAAAAAEAAAAAAAAAA5wcm9taXNlZF9jZW50cwAAAAAACwAAAAAAAAAHc3BvbnNvcgAAAAATAAAAAAAAAAVzdGF0ZQAAAAAAB9AAAAAFU3RhdGUAAAAAAAAAAAAABXZvdGVzAAAAAAAD6gAAB9AAAAAEVm90ZQ==",
        "AAAAAQAAADZBIGp1ZGdlJ3MgbGF0ZXN0IHdvcmQ6IHRoZSBsaXN0IHRoZXkgc2lnbmVkLCBhbmQgd2hlbi4AAAAAAAAAAAAEVm90ZQAAAAQAAAAAAAAAAmF0AAAAAAAGAAAAAAAAAAVqdWRnZQAAAAAAAAQAAAAAAAAABGxpc3QAAAPuAAAAIAAAAFZDb3VudHMgdXAgZm9yIGVhY2gganVkZ2UsIHNvIGFuIG9sZGVyIHNpZ25hdHVyZSBjYW4ndCBiZSBwbGF5ZWQgYmFjayBvdmVyIGEgbmV3ZXIgb25lLgAAAAAABHR1cm4AAAAE",
        "AAAAAQAAAAAAAAAAAAAABUp1ZGdlAAAAAAAAAgAAADZUaGUgcGFzc2tleSdzIHB1YmxpYyBrZXk6IGFuIHVuY29tcHJlc3NlZCBQLTI1NiBwb2ludC4AAAAAAANrZXkAAAAD7gAAAEEAAAAAAAAABG5hbWUAAAAQ",
        "AAAAAQAAAAAAAAAAAAAABVJlYWR5AAAAAAAABwAAAC9XaGF0IHRoZSBsaXN0IHBheXMsIGFnYWluc3QgdGhlIGxvY2sncyBwcm9taXNlLgAAAAAFY2VudHMAAAAAAAALAAAAPFdoZW4gdGhlIHNwb25zb3IgbWF5IHRha2UgdGhlIG1vbmV5IGJhY2sgaWYgbm9ib2R5IHdhcyBwYWlkLgAAAApmcmVlX2FmdGVyAAAAAAAGAAAAAAAAAARoZWxkAAAACwAAAAAAAAAEbGlzdAAAA+4AAAAgAAAAAAAAAAZuZWVkZWQAAAAAAAQAAAAAAAAABnNpZ25lZAAAAAAABAAAAEtYTE0gaXQgdGFrZXMgYXQgdGhpcyBtb21lbnQncyByYXRlOyAwIHdoZW4gUHVyc2UgdHJ1c3RzIG5vIHByaWNlIHJpZ2h0IG5vdy4AAAAAB3N0cm9vcHMAAAAACw==",
        "AAAAAgAAAAAAAAAAAAAABVN0YXRlAAAAAAAAAwAAAAAAAAAAAAAABkxvY2tlZAAAAAAAAQAAABdQYWlkIGJ5IHRoaXMgUHVyc2UgcnVuLgAAAAAEUGFpZAAAAAEAAAAGAAAAAAAAAAAAAAAIUmV0dXJuZWQ=",
        "AAAAAgAAAAAAAAAAAAAABk9wZW5lZAAAAAAAAgAAAAEAAAAAAAAABFBhaWQAAAABAAAABgAAAAEAAABYUHVyc2UgcmVmdXNlZCB0aGUgcHJpY2UsIGFuZCB0aGlzIHJ1biBzYXlzIHdoeS4gTm90aGluZyBtb3ZlZCwgYW5kIGFueW9uZSBjYW4gdHJ5IGFnYWluLgAAAAdSZWZ1c2VkAAAAAAEAAAAG",
        "AAAABQAAAAAAAAAAAAAAC0xvY2tlZEV2ZW50AAAAAAEAAAAGbG9ja2VkAAAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAAB3Nwb25zb3IAAAAAEwAAAAAAAAAAAAAADnByb21pc2VkX2NlbnRzAAAAAAALAAAAAAAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAAAAAAE=",
        "AAAABQAAAAAAAAAAAAAAC09wZW5lZEV2ZW50AAAAAAEAAAAGb3BlbmVkAAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAAA3J1bgAAAAAGAAAAAAAAAAAAAAAEbGlzdAAAA+4AAAAgAAAAAAAAAAE=",
        "AAAABQAAAAAAAAAAAAAAC1NpZ25lZEV2ZW50AAAAAAEAAAAGc2lnbmVkAAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAABWp1ZGdlAAAAAAAABAAAAAAAAAAAAAAABGxpc3QAAAPuAAAAIAAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAADVJldHVybmVkRXZlbnQAAAAAAAABAAAACHJldHVybmVkAAAAAgAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAdzdHJvb3BzAAAAAAsAAAAAAAAAAQ==",
        "AAAAAAAAADpBbnlvbmUgY2FuIGFkZCBYTE0sIGZvciBleGFtcGxlIHdoZW4gaXRzIHByaWNlIGhhcyBmYWxsZW4uAAAAAAADYWRkAAAAAAMAAAAAAAAABGZyb20AAAATAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAA==",
        "AAAAAAAAAIlMb2NrIHByaXplIG1vbmV5LiBUaGUgYW1vdW50IG11c3QgY292ZXIgdGhlIHByb21pc2VkIGRvbGxhcnMgYXQgdGhpcyBtb21lbnQncyByYXRlLCBzbyBhCnByb21pc2UgdGhhdCBpc24ndCBmdW5kZWQgY2FuJ3QgYmUgc2hvd24gYXMgb25lLgAAAAAAAARsb2NrAAAABwAAAAAAAAAHc3BvbnNvcgAAAAATAAAAAAAAAARuYW1lAAAAEAAAAAAAAAAOcHJvbWlzZWRfY2VudHMAAAAAAAsAAAAAAAAABmp1ZGdlcwAAAAAD6gAAB9AAAAAFSnVkZ2UAAAAAAAAAAAAABm5lZWRlZAAAAAAABAAAAAAAAAAJZGVjaWRlX2J5AAAAAAAABgAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAQAAAAY=",
        "AAAAAAAAAKZQYXkgdGhlIHdpbm5lcnMgdGhlIGp1ZGdlcyBzaWduZWQuIEFueW9uZSBjYW4gY2FsbCBpdCwgc28gb25jZSBlbm91Z2gganVkZ2VzIGhhdmUgc2lnbmVkLApub2JvZHkgaGFzIHRvIGJlIGFza2VkLiBJdCBhbGwgaGFwcGVucyBpbiB0aGlzIHRyYW5zYWN0aW9uLCBvciBub3RoaW5nIGRvZXMuAAAAAAAEb3BlbgAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAd3aW5uZXJzAAAAA+oAAAfQAAAACE5ld0VudHJ5AAAAAQAAB9AAAAAGT3BlbmVkAAA=",
        "AAAAAAAAAK9SZWNvcmQgYSBqdWRnZSdzIHNpZ25hdHVyZS4gQW55b25lIGNhbiBkZWxpdmVyIGl0OiB0aGUgcGFzc2tleSBpcyB3aGF0IGNvdW50cy4gQSBqdWRnZSBjYW4KY2hhbmdlIHRoZWlyIG1pbmQgdW50aWwgdGhlIG1vbmV5IGhhcyBtb3ZlZCwgYW5kIG9ubHkgdGhlaXIgbmV3ZXN0IHNpZ25hdHVyZSBjb3VudHMuAAAAAARzaWduAAAABQAAAAAAAAACaWQAAAAAAAYAAAAAAAAABWp1ZGdlAAAAAAAABAAAAAAAAAAEbGlzdAAAA+4AAAAgAAAAAAAAAAR0dXJuAAAABAAAAAAAAAAJYXNzZXJ0aW9uAAAAAAAH0AAAAAlBc3NlcnRpb24AAAAAAAAA",
        "AAAAAAAAAD5FdmVyeXRoaW5nIGBvcGVuYCB3b3VsZCBhc2sgYWJvdXQgdGhpcyBsaXN0LCB3aXRob3V0IGRvaW5nIGl0LgAAAAAABXJlYWR5AAAAAAAAAgAAAAAAAAACaWQAAAAAAAYAAAAAAAAAB3dpbm5lcnMAAAAD6gAAB9AAAAAITmV3RW50cnkAAAABAAAH0AAAAAVSZWFkeQAAAA==",
        "AAAAAAAAAAAAAAAIZ2V0X2xvY2sAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPoAAAH0AAAAARMb2Nr",
        "AAAAAAAAAB1XaGF0IGEganVkZ2UncyBwYXNza2V5IHNpZ25zLgAAAAAAAAljaGFsbGVuZ2UAAAAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAFanVkZ2UAAAAAAAAEAAAAAAAAAARsaXN0AAAD7gAAACAAAAAAAAAABHR1cm4AAAAEAAAAAQAAA+4AAAAg",
        "AAAAAAAAALJHaXZlIHRoZSBzcG9uc29yIHdoYXQgaXNuJ3Qgb3dlZCB0byBhIHdpbm5lcjogdGhlIHJlc3QgYWZ0ZXIgYSBwYXltZW50LCBvciBldmVyeXRoaW5nIHdoZW4gdGhlCmRlYWRsaW5lIHBhc3NlZCB3aXRob3V0IG9uZS4gQW55b25lIGNhbiBjYWxsIGl0LCBhbmQgaXQgY2FuIG9ubHkgZ28gdG8gdGhlIHNwb25zb3IuAAAAAAAJZ2l2ZV9iYWNrAAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAACw==",
        "AAAAAAAAAIpXaGF0IGEgbGlzdCBvZiB3aW5uZXJzIGlzIGNhbGxlZCB3aGVuIGp1ZGdlcyBzaWduIGl0LiBJdCBuYW1lcyB0aGlzIGNvbnRyYWN0IGFuZCB0aGlzIGxvY2ssIHNvCmEgc2lnbmF0dXJlIGlzIHdvcnRoIG5vdGhpbmcgYW55d2hlcmUgZWxzZS4AAAAAAAlsaXN0X2hhc2gAAAAAAAACAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAHd2lubmVycwAAAAPqAAAH0AAAAAhOZXdFbnRyeQAAAAEAAAPuAAAAIA==",
        "AAAAAAAAAExBIHByaXplIG5vYm9keSBjbGFpbWVkIGJlZm9yZSBpdHMgZGVhZGxpbmUgY29tZXMgYmFjayBoZXJlLCBmb3IgYGdpdmVfYmFja2AuAAAACXVuY2xhaW1lZAAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZ3aW5uZXIAAAAAAAQAAAAA",
        "AAAAAAAAAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAIAAAAAAAAABXB1cnNlAAAAAAAAEwAAAAAAAAADeGxtAAAAABMAAAAA",
        "AAAAAQAAAAAAAAAAAAAACE5ld0VudHJ5AAAABAAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAAtkZXN0aW5hdGlvbgAAAAfQAAAAEEVudHJ5RGVzdGluYXRpb24AAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAJdXNkX2NlbnRzAAAAAAAACw==",
        "AAAAAgAAAAAAAAAAAAAAEEVudHJ5RGVzdGluYXRpb24AAAADAAAAAQAAAAAAAAAGV2FsbGV0AAAAAAABAAAAEwAAAAEAAAAAAAAABU11eGVkAAAAAAAAAgAAABMAAAAGAAAAAQAAAAAAAAAFQ2xhaW0AAAAAAAABAAAD7gAAACA=",
        "AAAAAQAAAF1XaGF0IGEgYnJvd3NlciBoYW5kcyBiYWNrIHdoZW4gc29tZWJvZHkgYXBwcm92ZXMgd2l0aCB0aGVpciBmaW5nZXJwcmludCwgZmFjZSBvciBzY3JlZW4gbG9jay4AAAAAAAAAAAAACUFzc2VydGlvbgAAAAAAAAMAAAAAAAAAEmF1dGhlbnRpY2F0b3JfZGF0YQAAAAAADgAAAAAAAAALY2xpZW50X2RhdGEAAAAADgAAACJyIGFuZCBzLCB3aXRoIHMgaW4gdGhlIGxvd2VyIGhhbGYuAAAAAAAJc2lnbmF0dXJlAAAAAAAD7gAAAEA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    add: this.txFromJSON<null>,
        lock: this.txFromJSON<u64>,
        open: this.txFromJSON<Opened>,
        sign: this.txFromJSON<null>,
        ready: this.txFromJSON<Ready>,
        get_lock: this.txFromJSON<Option<Lock>>,
        challenge: this.txFromJSON<Buffer>,
        give_back: this.txFromJSON<i128>,
        list_hash: this.txFromJSON<Buffer>,
        unclaimed: this.txFromJSON<null>
  }
}