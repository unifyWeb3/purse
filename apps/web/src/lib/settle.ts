import { rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { deployment } from "../deployment";
import type { SignedTx } from "./pending";

export type Settled =
  | { status: "success"; value: unknown }
  /** On-chain, and it had no effect. */
  | { status: "failed" }
  /** Never reached the chain, and no longer can. */
  | { status: "never" }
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

const lookUp = (hash: string): Promise<TxLookup> => new rpc.Server(deployment.rpcUrl).getTransaction(hash) as Promise<TxLookup>;

/**
 * Ask the network about a signed transaction until the answer is certain. "Never" needs one
 * node to say it has seen every ledger that could have held the transaction and it isn't
 * there. That uses the network's clock: the visitor's may be wrong by any amount.
 */
export async function settle(
  tx: SignedTx,
  { look = lookUp, everyMs = 5_000, stop = () => false }: { look?: (hash: string) => Promise<TxLookup>; everyMs?: number; stop?: () => boolean } = {},
): Promise<Settled> {
  for (;;) {
    try {
      const t = await look(tx.hash);
      if (t.status === "SUCCESS") return { status: "success", value: t.returnValue ? scValToNative(t.returnValue) : null };
      if (t.status === "FAILED") return { status: "failed" };
      if (tx.validUntil !== null) {
        // The node forgets old ledgers, so "not found" means nothing about those.
        if (Number(t.oldestLedgerCloseTime) >= tx.validUntil - 3_600) return { status: "forgotten" };
        if (Number(t.latestLedgerCloseTime) > tx.validUntil) return { status: "never" };
      }
    } catch {
      // The network is down, so there is no answer yet.
    }
    if (stop()) return { status: "stopped" };
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}
