import { useEffect, useState } from "react";
import type { Run } from "@purse/client";
import { fetchRunTxs, type ChainRunTxs } from "../lib/runEvents";
import { fetchRunHistory } from "../lib/runHistory";
import { getRunTxs, isComplete, mergeChainTxs, type RunTxs } from "../lib/runTxs";

/**
 * Where the transaction links on screen come from:
 *   events   read just now from the contract's recent events (RPC, about seven days)
 *   history  found just now in Horizon's full history and matched to the receipt
 *   saved    a copy kept by the app or this browser; the network could not confirm it
 */
export type TxSource = "looking" | "events" | "history" | "saved";

export async function lookUpRunTxs(run: Run): Promise<{ source: "events" | "history"; txs: ChainRunTxs } | null> {
  const recent = await fetchRunTxs(run).catch(() => null);
  if (recent && isComplete(run, recent)) return { source: "events", txs: recent };
  const history = await fetchRunHistory(run).catch(() => null);
  if (history) return { source: "history", txs: history };
  return recent && recent.pays.length > 0 ? { source: "events", txs: recent } : null;
}

/**
 * Transaction links for a run: saved ones at once, then whatever the network confirms.
 * `wanted` is false where there is nothing to link yet, which saves a phone several requests.
 */
export function useRunTxs(run: Run, wanted = true): RunTxs & { source: TxSource } {
  const [found, setFound] = useState<{ key: string; result: Awaited<ReturnType<typeof lookUpRunTxs>> } | null>(null);
  // Changes whenever the run moves on (a round, a refusal, a claim), so new links appear.
  const key = `${run.id}:${run.receipts.length}:${run.refusals.length}:${run.entries.map((e) => e.status).join()}`;

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void lookUpRunTxs(run).then((result) => live && setFound({ key, result }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wanted]);

  const saved = getRunTxs(run.id);
  if (found?.key !== key) return { ...saved, source: "looking" };
  if (!found.result) return { ...saved, source: "saved" };
  return { ...mergeChainTxs(saved, found.result.txs), source: found.result.source };
}
