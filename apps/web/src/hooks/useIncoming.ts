import { useCallback, useEffect, useRef, useState } from "react";
import type { Run } from "@purse/client";
import { getPurseClient } from "../lib/client";
import { incomingPrizes, prizeOf, type IncomingPrize } from "../lib/incoming";
import { walletFunds, type WalletFunds } from "../lib/walletFunds";
import { useNewest } from "./useNewest";

export interface ReceivedPrize extends IncomingPrize {
  /** From the run's own record. Null while it's being read, or when it can't be. */
  label: string | null;
  runName: string | null;
  run: Run | null;
  cents: bigint | null;
}

export type Incoming = { state: "loading" } | { state: "error" } | { state: "ready"; prizes: ReceivedPrize[]; funds: WalletFunds };

const WATCH_MS = 8_000;
/** Runs read for their names and dollars. Older prizes still show their XLM. */
const RUNS_READ = 12;

/** The prizes an address has received, and what it holds. Looks again while the page is in view. */
export function useIncoming(address: string | null): { incoming: Incoming; look: () => void } {
  const [found, setFound] = useState<{ address: string; incoming: Incoming } | null>(null);
  const [tick, setTick] = useState(0);
  const ask = useNewest();
  const runs = useRef(new Map<string, Run>());
  const look = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!address) return;
    const isNews = ask();
    const show = (incoming: Incoming) => isNews() && setFound({ address, incoming });
    (async () => {
      const [prizes, funds] = await Promise.all([incomingPrizes(address), walletFunds(address)]);
      const wanted = [...new Set(prizes.map((p) => p.runId))].slice(0, RUNS_READ).filter((id) => !runs.current.has(id.toString()));
      const describe = () =>
        prizes.map((p): ReceivedPrize => {
          const run = runs.current.get(p.runId.toString()) ?? null;
          const entry = run ? prizeOf(run, p, address) : null;
          return { ...p, run, runName: run?.name ?? null, label: entry?.label ?? null, cents: entry?.usdCents ?? null };
        });
      show({ state: "ready", prizes: describe(), funds });
      if (wanted.length === 0) return;
      await Promise.all(wanted.map((id) => getPurseClient().getRun(id).then((run) => run && runs.current.set(id.toString(), run), () => undefined)));
      show({ state: "ready", prizes: describe(), funds });
      // A look that failed doesn't take back what is known.
    })().catch(() => isNews() && setFound((now) => (now?.address === address && now.incoming.state === "ready" ? now : { address, incoming: { state: "error" } })));
  }, [address, tick, ask]);

  useEffect(() => {
    if (!address) return;
    const timer = window.setInterval(() => document.visibilityState === "visible" && look(), WATCH_MS);
    return () => window.clearInterval(timer);
  }, [address, look]);

  return { incoming: found && found.address === address ? found.incoming : { state: "loading" }, look };
}
