import { rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";
import type { SignedTx } from "./pending";

export type Settled =
  | { status: "success"; value: unknown }
  /** On-chain, and it had no effect. */
  | { status: "failed" }
  /** Never reached the chain, and no longer can. */
  | { status: "never" }
  /** Something else already did what it was for. */
  | { status: "overtaken" }
  /** So old that the node no longer knows. */
  | { status: "forgotten" }
  | { status: "stopped" };

/** What a node knows about a transaction, and up to which ledger time it knows it. */
export interface TxLookup {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  returnValue?: xdr.ScVal;
  latestLedgerCloseTime: number | string;
  oldestLedgerCloseTime: number | string;
}

export interface SettleOptions {
  look?: (hash: string) => Promise<TxLookup>;
  /** Has another transaction done the same? Saves waiting for one that can only fail. */
  overtaken?: () => Promise<boolean>;
  everyMs?: number;
  stop?: () => boolean;
}

const lookUp = (hash: string): Promise<TxLookup> => new rpc.Server(deployment.rpcUrl).getTransaction(hash) as Promise<TxLookup>;

const ended = (t: TxLookup): Settled | null =>
  t.status === "SUCCESS" ? { status: "success", value: t.returnValue ? scValToNative(t.returnValue) : null } : t.status === "FAILED" ? { status: "failed" } : null;

/**
 * Ask the network about a signed transaction until the answer is certain. "Never" needs a
 * node to say, twice, that it has seen every ledger that could have held the transaction and
 * it isn't there. That uses the network's clock: the visitor's may be wrong by any amount.
 */
export async function settle(tx: SignedTx, { look = lookUp, overtaken = async () => false, everyMs = 5_000, stop = () => false }: SettleOptions = {}): Promise<Settled> {
  let missing = 0;
  for (;;) {
    try {
      const t = await look(tx.hash);
      const end = ended(t);
      if (end) return end;
      if (tx.validUntil !== null) {
        // The node forgets old ledgers, so "not found" means nothing about those.
        if (Number(t.oldestLedgerCloseTime) >= tx.validUntil - 3_600) return { status: "forgotten" };
        // It reads the transaction before the ledger times, so one answer may straddle a new ledger.
        if (Number(t.latestLedgerCloseTime) > tx.validUntil && ++missing >= 2) return { status: "never" };
      }
      if (await overtaken()) return ended(await look(tx.hash)) ?? { status: "overtaken" };
    } catch {
      // The network is down, so there is no answer yet.
    }
    if (stop()) return { status: "stopped" };
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}
