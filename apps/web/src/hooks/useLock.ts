import { useCallback, useEffect, useState } from "react";
import { ClaspClient, type Lock } from "@purse/client/clasp";
import type { Load } from "./data";
import { useNewest } from "./useNewest";

export const clasp = new ClaspClient();
const WATCH_MS = 6_000;

/** One lock, read from the contract, and again while something can still happen to it. */
export function useLock(id: bigint | null): { load: Load<Lock | null>; reload: () => void } {
  const [load, setLoad] = useState<Load<Lock | null>>({ state: "loading" });
  const [tick, setTick] = useState(0);
  const newest = useNewest();
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const settled = load.state === "ready" && load.data?.state.kind !== "locked";

  useEffect(() => {
    if (id === null) return setLoad({ state: "ready", data: null });
    let here = true;
    const isNewest = newest();
    clasp.getLock(id).then(
      (lock) => here && isNewest() && setLoad({ state: "ready", data: lock }),
      () => here && setLoad((l) => (l.state === "ready" ? l : { state: "error" })),
    );
    return () => {
      here = false;
    };
  }, [id, tick, newest]);

  useEffect(() => {
    if (settled || id === null) return;
    const timer = window.setInterval(() => document.visibilityState === "visible" && setTick((t) => t + 1), WATCH_MS);
    return () => window.clearInterval(timer);
  }, [settled, id]);

  return { load, reload };
}
