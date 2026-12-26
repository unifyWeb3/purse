import { useEffect, useState } from "react";
import type { Run } from "@purse/client";
import { fetchRunTxs, type ChainRunTxs } from "../lib/runEvents";
import { getRunTxs, mergeChainTxs, type RunTxs } from "../lib/runTxs";

/** Transaction links for a run: known ones at once, then everything the contract's events show. */
export function useRunTxs(run: Run): RunTxs {
  const [chain, setChain] = useState<{ key: string; txs: ChainRunTxs } | null>(null);
  // Changes whenever the run moves on (a round, a refusal, a claim), so new links appear.
  const key = `${run.id}:${run.receipts.length}:${run.refusals.length}:${run.entries.map((e) => e.status).join()}`;

  useEffect(() => {
    let live = true;
    fetchRunTxs(run).then(
      (txs) => live && setChain({ key, txs }),
      () => undefined, // Links are extra; the receipt itself comes from contract state.
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const known = getRunTxs(run.id);
  return chain?.key === key ? mergeChainTxs(known, chain.txs) : known;
}
