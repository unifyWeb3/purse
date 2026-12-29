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
    contractId: "CDUVFYORXWGH7YMVE54WYAJ4ED2QQWBVZXAKQIFHVKPFUCVFI5JNNOME",
  }
} as const


/**
 * The rules of a sealed judging, all of them fixed when the money is locked.
 */
export interface Jury {
  /**
 * In the order of the judges.
 */
ballots: Array<BallotKeys>;
  entries: Array<Entrant>;
  /**
 * Dollars, in cents, for the first place, the second, and so on.
 */
prizes: Array<i128>;
  /**
 * Scores go from 0 to this.
 */
top: u32;
}


export interface Lock {
  /**
 * The list that enough judges signed. One of them signing something else later doesn't undo it.
 */
agreed: Option<Buffer>;
  /**
 * When the judges first agreed, or 0. A corrected list doesn't start the clock again, so judges
 * can't keep the sponsor's money waiting for ever.
 */
agreed_at: u64;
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
 * Is this the list `open` pays?
 */
agreed: boolean;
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


/**
 * What this contract keeps of it.
 */
export interface Ballot {
  /**
 * One bit for each judge who has handed in a sheet.
 */
cast: u32;
  /**
 * One bit for each judge who has taken the missing judges out of their sheet.
 */
covered: u32;
  entries: Array<Entrant>;
  /**
 * Each judge's keys for these entries.
 */
keys: Array<Buffer>;
  keys_hash: Buffer;
  /**
 * One bit for each judge who scored, but was left out for not doing that.
 */
left_out: u32;
  /**
 * When somebody was last left out, or 0. The others then have to cover once more.
 */
left_out_at: u64;
  prizes: Array<i128>;
  top: u32;
}

export type Opened = {tag: "Paid", values: readonly [u64]} | {tag: "Refused", values: readonly [u64]};


/**
 * Somebody who may win, known before the judging.
 */
export interface Entrant {
  /**
 * A wallet, or a muxed address. No claim links: the address is fixed before anyone has won.
 */
destination: EntryDestination;
  label: string;
}








export interface NewEntry {
  deadline: u64;
  destination: EntryDestination;
  label: string;
  usd_cents: i128;
}

export type EntryDestination = {tag: "Wallet", values: readonly [string]} | {tag: "Muxed", values: readonly [string, u64]} | {tag: "Claim", values: readonly [Buffer]};


/**
 * A judge's keys for one jury: a point for each entry they may have to score, and a proof that they
 * know the secret behind every one. Without it a judge could pick keys that undo another's mask.
 */
export interface BallotKeys {
  keys: Buffer;
  /**
 * R (64 bytes), then z (32 bytes).
 */
proof: Buffer;
}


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
   * Construct and simulate a cast transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Hand in a judge's sealed scores: once, for every entry, and for good. Anyone can deliver it.
   */
  cast: ({id, judge, sheet, assertion}: {id: u64, judge: u32, sheet: Buffer, assertion: Assertion}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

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
   * sign another list until the money has moved, and only their newest signature counts. Once
   * enough of them agree, only as many judges agreeing on another list can change what is paid.
   */
  sign: ({id, judge, list, turn, assertion}: {id: u64, judge: u32, list: Buffer, turn: u32, assertion: Assertion}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Add the sheets up and pay the entries with the highest totals. Anyone can call it, and there
   * is nothing to choose.
   */
  count: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Opened>>

  /**
   * Construct and simulate a cover transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * When the time is up and a judge never scored, the others take the masks they shared with that
   * judge out of their own sheets, and the count goes on without them, as long as `needed` judges do
   * so. The proof can only come from the judge's own secret, so no passkey is asked.
   */
  cover: ({id, judge, cover}: {id: u64, judge: u32, cover: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a ready transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Everything `open` would ask about this list, without doing it.
   */
  ready: ({id, winners}: {id: u64, winners: Array<NewEntry>}, options?: MethodOptions) => Promise<AssembledTransaction<Ready>>

  /**
   * Construct and simulate a totals transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Each entry's total, once every sheet that counts is in. No sheet is opened for it.
   */
  totals: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Array<u32>>>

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
   * Construct and simulate a get_sheet transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * A judge's sealed scores as they were handed in: one point of the curve for every entry.
   */
  get_sheet: ({id, judge}: {id: u64, judge: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Buffer>>>

  /**
   * Construct and simulate a give_back transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Give the sponsor what isn't owed to a winner: the rest after a payment, or everything when the
   * deadline passed without one. Anyone can call it, and it can only go to the sponsor.
   */
  give_back: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a leave_out transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * A judge who scored, but doesn't cover for the ones who are missing, can't hold the others up
   * either while `needed` others are left. Two days after the deadline anyone can have them left
   * out, and the rest cover once more. Otherwise two judges working together could send the money back to the sponsor.
   */
  leave_out: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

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

  /**
   * Construct and simulate a get_ballot transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_ballot: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Ballot>>>

  /**
   * Construct and simulate a check_sheet transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Would this sheet be taken? For anyone who wants to try, without a passkey and without sending.
   */
  check_sheet: ({id, judge, sheet}: {id: u64, judge: u32, sheet: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a lock_sealed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Lock prize money for a judging nobody can look into. The entries with their addresses, the
   * prizes for each place, the judges and the highest score are public and fixed from here on.
   * `needed` is the fewest sheets that may be counted.
   */
  lock_sealed: ({sponsor, name, judges, needed, decide_by, stroops, jury}: {sponsor: string, name: string, judges: Array<Judge>, needed: u32, decide_by: u64, stroops: i128, jury: Jury}, options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a sheet_challenge transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * What a judge's passkey signs to hand in a sheet.
   */
  sheet_challenge: ({id, judge, sheet}: {id: u64, judge: u32, sheet: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<Buffer>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {purse, xlm, first}: {purse: string, xlm: string, first: u64},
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
    return ContractClient.deploy({purse, xlm, first}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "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",
        "AAAAAQAAAB9XaGF0IHRoaXMgY29udHJhY3Qga2VlcHMgb2YgaXQuAAAAAAAAAAAGQmFsbG90AAAAAAAJAAAAMU9uZSBiaXQgZm9yIGVhY2gganVkZ2Ugd2hvIGhhcyBoYW5kZWQgaW4gYSBzaGVldC4AAAAAAAAEY2FzdAAAAAQAAABLT25lIGJpdCBmb3IgZWFjaCBqdWRnZSB3aG8gaGFzIHRha2VuIHRoZSBtaXNzaW5nIGp1ZGdlcyBvdXQgb2YgdGhlaXIgc2hlZXQuAAAAAAdjb3ZlcmVkAAAAAAQAAAAAAAAAB2VudHJpZXMAAAAD6gAAB9AAAAAHRW50cmFudAAAAAAkRWFjaCBqdWRnZSdzIGtleXMgZm9yIHRoZXNlIGVudHJpZXMuAAAABGtleXMAAAPqAAAADgAAAAAAAAAJa2V5c19oYXNoAAAAAAAD7gAAACAAAABHT25lIGJpdCBmb3IgZWFjaCBqdWRnZSB3aG8gc2NvcmVkLCBidXQgd2FzIGxlZnQgb3V0IGZvciBub3QgZG9pbmcgdGhhdC4AAAAACGxlZnRfb3V0AAAABAAAAE9XaGVuIHNvbWVib2R5IHdhcyBsYXN0IGxlZnQgb3V0LCBvciAwLiBUaGUgb3RoZXJzIHRoZW4gaGF2ZSB0byBjb3ZlciBvbmNlIG1vcmUuAAAAAAtsZWZ0X291dF9hdAAAAAAGAAAAAAAAAAZwcml6ZXMAAAAAA+oAAAALAAAAAAAAAAN0b3AAAAAABA==",
        "AAAAAgAAAAAAAAAAAAAABk9wZW5lZAAAAAAAAgAAAAEAAAAAAAAABFBhaWQAAAABAAAABgAAAAEAAABYUHVyc2UgcmVmdXNlZCB0aGUgcHJpY2UsIGFuZCB0aGlzIHJ1biBzYXlzIHdoeS4gTm90aGluZyBtb3ZlZCwgYW5kIGFueW9uZSBjYW4gdHJ5IGFnYWluLgAAAAdSZWZ1c2VkAAAAAAEAAAAG",
        "AAAAAQAAAC9Tb21lYm9keSB3aG8gbWF5IHdpbiwga25vd24gYmVmb3JlIHRoZSBqdWRnaW5nLgAAAAAAAAAAB0VudHJhbnQAAAAAAgAAAFlBIHdhbGxldCwgb3IgYSBtdXhlZCBhZGRyZXNzLiBObyBjbGFpbSBsaW5rczogdGhlIGFkZHJlc3MgaXMgZml4ZWQgYmVmb3JlIGFueW9uZSBoYXMgd29uLgAAAAAAAAtkZXN0aW5hdGlvbgAAAAfQAAAAEEVudHJ5RGVzdGluYXRpb24AAAAAAAAABWxhYmVsAAAAAAAAEA==",
        "AAAABQAAAAAAAAAAAAAACUNhc3RFdmVudAAAAAAAAAEAAAAEY2FzdAAAAAMAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAFanVkZ2UAAAAAAAAEAAAAAAAAAAAAAAAFc2hlZXQAAAAAAAPuAAAAIAAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAAC0xvY2tlZEV2ZW50AAAAAAEAAAAGbG9ja2VkAAAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAAB3Nwb25zb3IAAAAAEwAAAAAAAAAAAAAADnByb21pc2VkX2NlbnRzAAAAAAALAAAAAAAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAAAAAAE=",
        "AAAABQAAAAAAAAAAAAAAC09wZW5lZEV2ZW50AAAAAAEAAAAGb3BlbmVkAAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAAA3J1bgAAAAAGAAAAAAAAAAAAAAAEbGlzdAAAA+4AAAAgAAAAAAAAAAE=",
        "AAAABQAAAAAAAAAAAAAAC1NpZ25lZEV2ZW50AAAAAAEAAAAGc2lnbmVkAAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAABWp1ZGdlAAAAAAAABAAAAAAAAAAAAAAABGxpc3QAAAPuAAAAIAAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAADENvdW50ZWRFdmVudAAAAAEAAAAHY291bnRlZAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAAA3J1bgAAAAAGAAAAAAAAAAAAAAAGdG90YWxzAAAAAAPqAAAABAAAAAAAAAAB",
        "AAAABQAAAAAAAAAAAAAADVJldHVybmVkRXZlbnQAAAAAAAABAAAACHJldHVybmVkAAAAAgAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAdzdHJvb3BzAAAAAAsAAAAAAAAAAQ==",
        "AAAAAAAAADpBbnlvbmUgY2FuIGFkZCBYTE0sIGZvciBleGFtcGxlIHdoZW4gaXRzIHByaWNlIGhhcyBmYWxsZW4uAAAAAAADYWRkAAAAAAMAAAAAAAAABGZyb20AAAATAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAA==",
        "AAAAAAAAAFxIYW5kIGluIGEganVkZ2UncyBzZWFsZWQgc2NvcmVzOiBvbmNlLCBmb3IgZXZlcnkgZW50cnksIGFuZCBmb3IgZ29vZC4gQW55b25lIGNhbiBkZWxpdmVyIGl0LgAAAARjYXN0AAAABAAAAAAAAAACaWQAAAAAAAYAAAAAAAAABWp1ZGdlAAAAAAAABAAAAAAAAAAFc2hlZXQAAAAAAAAOAAAAAAAAAAlhc3NlcnRpb24AAAAAAAfQAAAACUFzc2VydGlvbgAAAAAAAAA=",
        "AAAAAAAAAIlMb2NrIHByaXplIG1vbmV5LiBUaGUgYW1vdW50IG11c3QgY292ZXIgdGhlIHByb21pc2VkIGRvbGxhcnMgYXQgdGhpcyBtb21lbnQncyByYXRlLCBzbyBhCnByb21pc2UgdGhhdCBpc24ndCBmdW5kZWQgY2FuJ3QgYmUgc2hvd24gYXMgb25lLgAAAAAAAARsb2NrAAAABwAAAAAAAAAHc3BvbnNvcgAAAAATAAAAAAAAAARuYW1lAAAAEAAAAAAAAAAOcHJvbWlzZWRfY2VudHMAAAAAAAsAAAAAAAAABmp1ZGdlcwAAAAAD6gAAB9AAAAAFSnVkZ2UAAAAAAAAAAAAABm5lZWRlZAAAAAAABAAAAAAAAAAJZGVjaWRlX2J5AAAAAAAABgAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAQAAAAY=",
        "AAAAAAAAAKZQYXkgdGhlIHdpbm5lcnMgdGhlIGp1ZGdlcyBzaWduZWQuIEFueW9uZSBjYW4gY2FsbCBpdCwgc28gb25jZSBlbm91Z2gganVkZ2VzIGhhdmUgc2lnbmVkLApub2JvZHkgaGFzIHRvIGJlIGFza2VkLiBJdCBhbGwgaGFwcGVucyBpbiB0aGlzIHRyYW5zYWN0aW9uLCBvciBub3RoaW5nIGRvZXMuAAAAAAAEb3BlbgAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAd3aW5uZXJzAAAAA+oAAAfQAAAACE5ld0VudHJ5AAAAAQAAB9AAAAAGT3BlbmVkAAA=",
        "AAAAAAAAARBSZWNvcmQgYSBqdWRnZSdzIHNpZ25hdHVyZS4gQW55b25lIGNhbiBkZWxpdmVyIGl0OiB0aGUgcGFzc2tleSBpcyB3aGF0IGNvdW50cy4gQSBqdWRnZSBjYW4Kc2lnbiBhbm90aGVyIGxpc3QgdW50aWwgdGhlIG1vbmV5IGhhcyBtb3ZlZCwgYW5kIG9ubHkgdGhlaXIgbmV3ZXN0IHNpZ25hdHVyZSBjb3VudHMuIE9uY2UKZW5vdWdoIG9mIHRoZW0gYWdyZWUsIG9ubHkgYXMgbWFueSBqdWRnZXMgYWdyZWVpbmcgb24gYW5vdGhlciBsaXN0IGNhbiBjaGFuZ2Ugd2hhdCBpcyBwYWlkLgAAAARzaWduAAAABQAAAAAAAAACaWQAAAAAAAYAAAAAAAAABWp1ZGdlAAAAAAAABAAAAAAAAAAEbGlzdAAAA+4AAAAgAAAAAAAAAAR0dXJuAAAABAAAAAAAAAAJYXNzZXJ0aW9uAAAAAAAH0AAAAAlBc3NlcnRpb24AAAAAAAAA",
        "AAAAAAAAAHJBZGQgdGhlIHNoZWV0cyB1cCBhbmQgcGF5IHRoZSBlbnRyaWVzIHdpdGggdGhlIGhpZ2hlc3QgdG90YWxzLiBBbnlvbmUgY2FuIGNhbGwgaXQsIGFuZCB0aGVyZQppcyBub3RoaW5nIHRvIGNob29zZS4AAAAAAAVjb3VudAAAAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAB9AAAAAGT3BlbmVkAAA=",
        "AAAAAAAAAQ9XaGVuIHRoZSB0aW1lIGlzIHVwIGFuZCBhIGp1ZGdlIG5ldmVyIHNjb3JlZCwgdGhlIG90aGVycyB0YWtlIHRoZSBtYXNrcyB0aGV5IHNoYXJlZCB3aXRoIHRoYXQKanVkZ2Ugb3V0IG9mIHRoZWlyIG93biBzaGVldHMsIGFuZCB0aGUgY291bnQgZ29lcyBvbiB3aXRob3V0IHRoZW0sIGFzIGxvbmcgYXMgYG5lZWRlZGAganVkZ2VzIGRvCnNvLiBUaGUgcHJvb2YgY2FuIG9ubHkgY29tZSBmcm9tIHRoZSBqdWRnZSdzIG93biBzZWNyZXQsIHNvIG5vIHBhc3NrZXkgaXMgYXNrZWQuAAAAAAVjb3ZlcgAAAAAAAAMAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAVqdWRnZQAAAAAAAAQAAAAAAAAABWNvdmVyAAAAAAAADgAAAAA=",
        "AAAAAAAAAD5FdmVyeXRoaW5nIGBvcGVuYCB3b3VsZCBhc2sgYWJvdXQgdGhpcyBsaXN0LCB3aXRob3V0IGRvaW5nIGl0LgAAAAAABXJlYWR5AAAAAAAAAgAAAAAAAAACaWQAAAAAAAYAAAAAAAAAB3dpbm5lcnMAAAAD6gAAB9AAAAAITmV3RW50cnkAAAABAAAH0AAAAAVSZWFkeQAAAA==",
        "AAAAAAAAAFJFYWNoIGVudHJ5J3MgdG90YWwsIG9uY2UgZXZlcnkgc2hlZXQgdGhhdCBjb3VudHMgaXMgaW4uIE5vIHNoZWV0IGlzIG9wZW5lZCBmb3IgaXQuAAAAAAAGdG90YWxzAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPqAAAABA==",
        "AAAAAAAAAAAAAAAIZ2V0X2xvY2sAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPoAAAH0AAAAARMb2Nr",
        "AAAAAAAAAB1XaGF0IGEganVkZ2UncyBwYXNza2V5IHNpZ25zLgAAAAAAAAljaGFsbGVuZ2UAAAAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAFanVkZ2UAAAAAAAAEAAAAAAAAAARsaXN0AAAD7gAAACAAAAAAAAAABHR1cm4AAAAEAAAAAQAAA+4AAAAg",
        "AAAAAAAAAFdBIGp1ZGdlJ3Mgc2VhbGVkIHNjb3JlcyBhcyB0aGV5IHdlcmUgaGFuZGVkIGluOiBvbmUgcG9pbnQgb2YgdGhlIGN1cnZlIGZvciBldmVyeSBlbnRyeS4AAAAACWdldF9zaGVldAAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAVqdWRnZQAAAAAAAAQAAAABAAAD6AAAAA4=",
        "AAAAAAAAALJHaXZlIHRoZSBzcG9uc29yIHdoYXQgaXNuJ3Qgb3dlZCB0byBhIHdpbm5lcjogdGhlIHJlc3QgYWZ0ZXIgYSBwYXltZW50LCBvciBldmVyeXRoaW5nIHdoZW4gdGhlCmRlYWRsaW5lIHBhc3NlZCB3aXRob3V0IG9uZS4gQW55b25lIGNhbiBjYWxsIGl0LCBhbmQgaXQgY2FuIG9ubHkgZ28gdG8gdGhlIHNwb25zb3IuAAAAAAAJZ2l2ZV9iYWNrAAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAACw==",
        "AAAAAAAAASxBIGp1ZGdlIHdobyBzY29yZWQsIGJ1dCBkb2Vzbid0IGNvdmVyIGZvciB0aGUgb25lcyB3aG8gYXJlIG1pc3NpbmcsIGNhbid0IGhvbGQgdGhlIG90aGVycyB1cAplaXRoZXIgd2hpbGUgYG5lZWRlZGAgb3RoZXJzIGFyZSBsZWZ0LiBUd28gZGF5cyBhZnRlciB0aGUgZGVhZGxpbmUgYW55b25lIGNhbiBoYXZlIHRoZW0gbGVmdApvdXQsIGFuZCB0aGUgcmVzdCBjb3ZlciBvbmNlIG1vcmUuIE90aGVyd2lzZSB0d28ganVkZ2VzIHdvcmtpbmcgdG9nZXRoZXIgY291bGQgc2VuZCB0aGUgbW9uZXkgYmFjayB0byB0aGUgc3BvbnNvci4AAAAJbGVhdmVfb3V0AAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAAA",
        "AAAAAAAAAIpXaGF0IGEgbGlzdCBvZiB3aW5uZXJzIGlzIGNhbGxlZCB3aGVuIGp1ZGdlcyBzaWduIGl0LiBJdCBuYW1lcyB0aGlzIGNvbnRyYWN0IGFuZCB0aGlzIGxvY2ssIHNvCmEgc2lnbmF0dXJlIGlzIHdvcnRoIG5vdGhpbmcgYW55d2hlcmUgZWxzZS4AAAAAAAlsaXN0X2hhc2gAAAAAAAACAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAHd2lubmVycwAAAAPqAAAH0AAAAAhOZXdFbnRyeQAAAAEAAAPuAAAAIA==",
        "AAAAAAAAAExBIHByaXplIG5vYm9keSBjbGFpbWVkIGJlZm9yZSBpdHMgZGVhZGxpbmUgY29tZXMgYmFjayBoZXJlLCBmb3IgYGdpdmVfYmFja2AuAAAACXVuY2xhaW1lZAAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZ3aW5uZXIAAAAAAAQAAAAA",
        "AAAAAAAAAAAAAAAKZ2V0X2JhbGxvdAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAD6AAAB9AAAAAGQmFsbG90AAA=",
        "AAAAAAAAAF5Xb3VsZCB0aGlzIHNoZWV0IGJlIHRha2VuPyBGb3IgYW55b25lIHdobyB3YW50cyB0byB0cnksIHdpdGhvdXQgYSBwYXNza2V5IGFuZCB3aXRob3V0IHNlbmRpbmcuAAAAAAALY2hlY2tfc2hlZXQAAAAAAwAAAAAAAAACaWQAAAAAAAYAAAAAAAAABWp1ZGdlAAAAAAAABAAAAAAAAAAFc2hlZXQAAAAAAAAOAAAAAQAAAAE=",
        "AAAAAAAAAOhMb2NrIHByaXplIG1vbmV5IGZvciBhIGp1ZGdpbmcgbm9ib2R5IGNhbiBsb29rIGludG8uIFRoZSBlbnRyaWVzIHdpdGggdGhlaXIgYWRkcmVzc2VzLCB0aGUKcHJpemVzIGZvciBlYWNoIHBsYWNlLCB0aGUganVkZ2VzIGFuZCB0aGUgaGlnaGVzdCBzY29yZSBhcmUgcHVibGljIGFuZCBmaXhlZCBmcm9tIGhlcmUgb24uCmBuZWVkZWRgIGlzIHRoZSBmZXdlc3Qgc2hlZXRzIHRoYXQgbWF5IGJlIGNvdW50ZWQuAAAAC2xvY2tfc2VhbGVkAAAAAAcAAAAAAAAAB3Nwb25zb3IAAAAAEwAAAAAAAAAEbmFtZQAAABAAAAAAAAAABmp1ZGdlcwAAAAAD6gAAB9AAAAAFSnVkZ2UAAAAAAAAAAAAABm5lZWRlZAAAAAAABAAAAAAAAAAJZGVjaWRlX2J5AAAAAAAABgAAAAAAAAAHc3Ryb29wcwAAAAALAAAAAAAAAARqdXJ5AAAH0AAAAARKdXJ5AAAAAQAAAAY=",
        "AAAAAAAAAFdgZmlyc3RgIGlzIHRoZSBmaXJzdCBsb2NrJ3MgbnVtYmVyLCBhYm92ZSBldmVyeSBudW1iZXIgb2YgYSBjb250cmFjdCB0aGlzIG9uZSByZXBsYWNlcy4AAAAADV9fY29uc3RydWN0b3IAAAAAAAADAAAAAAAAAAVwdXJzZQAAAAAAABMAAAAAAAAAA3hsbQAAAAATAAAAAAAAAAVmaXJzdAAAAAAAAAYAAAAA",
        "AAAAAAAAADBXaGF0IGEganVkZ2UncyBwYXNza2V5IHNpZ25zIHRvIGhhbmQgaW4gYSBzaGVldC4AAAAPc2hlZXRfY2hhbGxlbmdlAAAAAAMAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAVqdWRnZQAAAAAAAAQAAAAAAAAABXNoZWV0AAAAAAAD7gAAACAAAAABAAAD7gAAACA=",
        "AAAAAQAAAAAAAAAAAAAACE5ld0VudHJ5AAAABAAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAAtkZXN0aW5hdGlvbgAAAAfQAAAAEEVudHJ5RGVzdGluYXRpb24AAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAJdXNkX2NlbnRzAAAAAAAACw==",
        "AAAAAgAAAAAAAAAAAAAAEEVudHJ5RGVzdGluYXRpb24AAAADAAAAAQAAAAAAAAAGV2FsbGV0AAAAAAABAAAAEwAAAAEAAAAAAAAABU11eGVkAAAAAAAAAgAAABMAAAAGAAAAAQAAAAAAAAAFQ2xhaW0AAAAAAAABAAAD7gAAACA=",
        "AAAAAQAAAMBBIGp1ZGdlJ3Mga2V5cyBmb3Igb25lIGp1cnk6IGEgcG9pbnQgZm9yIGVhY2ggZW50cnkgdGhleSBtYXkgaGF2ZSB0byBzY29yZSwgYW5kIGEgcHJvb2YgdGhhdCB0aGV5Cmtub3cgdGhlIHNlY3JldCBiZWhpbmQgZXZlcnkgb25lLiBXaXRob3V0IGl0IGEganVkZ2UgY291bGQgcGljayBrZXlzIHRoYXQgdW5kbyBhbm90aGVyJ3MgbWFzay4AAAAAAAAACkJhbGxvdEtleXMAAAAAAAIAAAAAAAAABGtleXMAAAAOAAAAIFIgKDY0IGJ5dGVzKSwgdGhlbiB6ICgzMiBieXRlcykuAAAABXByb29mAAAAAAAD7gAAAGA=",
        "AAAAAQAAAF1XaGF0IGEgYnJvd3NlciBoYW5kcyBiYWNrIHdoZW4gc29tZWJvZHkgYXBwcm92ZXMgd2l0aCB0aGVpciBmaW5nZXJwcmludCwgZmFjZSBvciBzY3JlZW4gbG9jay4AAAAAAAAAAAAACUFzc2VydGlvbgAAAAAAAAMAAAAAAAAAEmF1dGhlbnRpY2F0b3JfZGF0YQAAAAAADgAAAAAAAAALY2xpZW50X2RhdGEAAAAADgAAACJyIGFuZCBzLCB3aXRoIHMgaW4gdGhlIGxvd2VyIGhhbGYuAAAAAAAJc2lnbmF0dXJlAAAAAAAD7gAAAEA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    add: this.txFromJSON<null>,
        cast: this.txFromJSON<null>,
        lock: this.txFromJSON<u64>,
        open: this.txFromJSON<Opened>,
        sign: this.txFromJSON<null>,
        count: this.txFromJSON<Opened>,
        cover: this.txFromJSON<null>,
        ready: this.txFromJSON<Ready>,
        totals: this.txFromJSON<Array<u32>>,
        get_lock: this.txFromJSON<Option<Lock>>,
        challenge: this.txFromJSON<Buffer>,
        get_sheet: this.txFromJSON<Option<Buffer>>,
        give_back: this.txFromJSON<i128>,
        leave_out: this.txFromJSON<null>,
        list_hash: this.txFromJSON<Buffer>,
        unclaimed: this.txFromJSON<null>,
        get_ballot: this.txFromJSON<Option<Ballot>>,
        check_sheet: this.txFromJSON<boolean>,
        lock_sealed: this.txFromJSON<u64>,
        sheet_challenge: this.txFromJSON<Buffer>
  }
}