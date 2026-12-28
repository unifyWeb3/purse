import { useCallback, useEffect, useRef, useState } from "react";
import type { RateQuote, Run } from "@purse/client";
import { getPurseClient, isDeploymentUnavailable } from "../lib/client";

export type Load<T> =
  | { state: "loading" }
  | { state: "undeployed" }
  | { state: "error" }
  | { state: "ready"; data: T };

/** A run another page has just read, so that the next page can open with it. Used once. */
let primed: Run | null = null;
export function primeRun(run: Run): void {
  primed = run;
}
function takePrimed(runId: bigint | null): Run | null {
  if (primed === null || primed.id !== runId) return null;
  const run = primed;
  primed = null;
  return run;
}

const WATCH_MS = 15_000;

/** Something can still happen to it: a payment, or a winner claiming. */
const canChange = (run: Run) => run.entries.some((e) => e.status === "pending" || e.status === "held");
const same = (a: Run, b: Run) => {
  const text = (run: Run) => JSON.stringify(run, (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
  return text(a) === text(b);
};

/**
 * Load one run from the contract. `null` data means no run with that ID. While a run can still
 * change it is read again now and then, so an open page doesn't go on showing what is no longer so.
 */
export function useRun(runId: bigint | null): { load: Load<Run | null>; reload: () => void } {
  const [ready] = useState(() => takePrimed(runId));
  const [load, setLoad] = useState<Load<Run | null>>(ready ? { state: "ready", data: ready } : { state: "loading" });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const key = runId === null ? "" : runId.toString();
  const lastKey = useRef<string | null>(ready ? key : null);
  // Reads can overlap and answer out of order. An answer to an earlier question than the one shown is old news.
  const asked = useRef(0);
  const shown = useRef(0);
  const isNewest = (question: number) => {
    if (question < shown.current) return false;
    shown.current = question;
    return true;
  };

  useEffect(() => {
    if (runId === null) {
      setLoad({ state: "ready", data: null });
      return;
    }
    let live = true;
    // A reload of the same run refreshes quietly so child state (pay progress) survives.
    if (lastKey.current !== key) setLoad({ state: "loading" });
    lastKey.current = key;
    const question = ++asked.current;
    (async () => {
      try {
        const run = await getPurseClient().getRun(runId);
        if (live && isNewest(question)) setLoad({ state: "ready", data: run });
      } catch (error) {
        // A second look that failed doesn't take the page away: the run is looked at again below.
        if (live && isNewest(question)) setLoad((now) => (now.state === "ready" ? now : { state: isDeploymentUnavailable(error) ? "undeployed" : "error" }));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  const watched = load.state === "ready" && load.data !== null && canChange(load.data);
  useEffect(() => {
    if (runId === null || !watched) return;
    let live = true;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      // Nobody asked for this read, so a failure keeps what is on screen, and no news changes nothing.
      const question = ++asked.current;
      getPurseClient().getRun(runId).then(
        (run) => live && run && isNewest(question) && setLoad((now) => (now.state === "ready" && now.data?.id === run.id && !same(now.data, run) ? { state: "ready", data: run } : now)),
        () => undefined,
      );
    }, WATCH_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, watched]);

  return { load, reload };
}

/** Live oracle read (contract `get_rate`), optionally re-read on an interval. */
export function useRate(refreshMs?: number): { load: Load<RateQuote>; reading: boolean; refresh: () => void } {
  const [load, setLoad] = useState<Load<RateQuote>>({ state: "loading" });
  const [reading, setReading] = useState(true);
  const seq = useRef(0);

  const refresh = useCallback(() => {
    const mine = ++seq.current;
    setReading(true);
    (async () => {
      try {
        const quote = await getPurseClient().getRate();
        if (mine === seq.current) setLoad({ state: "ready", data: quote });
      } catch (error) {
        if (mine === seq.current) setLoad({ state: isDeploymentUnavailable(error) ? "undeployed" : "error" });
      } finally {
        if (mine === seq.current) setReading(false);
      }
    })();
  }, []);

  /** An answer that comes back after the page has moved on is dropped. */
  const forget = useCallback(() => {
    seq.current++;
  }, []);
  useEffect(() => {
    refresh();
    if (!refreshMs) return;
    const id = window.setInterval(() => !document.hidden && refresh(), refreshMs);
    return () => {
      window.clearInterval(id);
      forget();
    };
  }, [refresh, refreshMs, forget]);

  return { load, reading, refresh };
}
