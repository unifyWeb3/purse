import { useEffect, useState } from "react";
import type { Run } from "@purse/client";
import { fetchRunTxs, type ChainRunTxs } from "../lib/runEvents";
import { memoEntryFor } from "../lib/memoList";
import { fetchRunHistory, firstDestinations } from "../lib/runHistory";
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
  const looked = found?.key === key;
  const txs = looked && found.result ? mergeChainTxs(saved, found.result.txs) : saved;
  const listedAs = useReplacedExchanges(txs);
  const fixes = Object.fromEntries(Object.entries(txs.fixes).map(([i, fix]) => [i, { ...fix, wasListedAs: fix.wasListedAs ?? listedAs[i] ?? null }]));
  return { ...txs, fixes, source: !looked ? "looking" : found.result ? found.result.source : "saved" };
}

/** The exchange an address belonged to before the organizer replaced it, so that a receipt says why to everyone. */
function useReplacedExchanges(txs: RunTxs): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const create = Object.values(txs.fixes).some((f) => f.wasListedAs === null) ? txs.create : undefined;
  useEffect(() => {
    if (!create) return;
    let live = true;
    firstDestinations(create).then(
      (addresses) => live && setNames(Object.fromEntries(addresses.flatMap((a, i) => (a && memoEntryFor(a)?.name ? [[String(i), memoEntryFor(a)!.name!]] : [])))),
      () => undefined, // the receipt then says only that the address was replaced
    );
    return () => {
      live = false;
    };
  }, [create]);
  return names;
}
