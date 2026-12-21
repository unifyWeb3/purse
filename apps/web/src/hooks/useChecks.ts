import { useCallback, useEffect, useRef, useState } from "react";
import type { Run } from "@purse/client";
import { deployment } from "../deployment";
import { checkDestination, type CheckResult } from "../lib/readiness";

/**
 * Per-entry address check for a run. Only entries still waiting to be paid are
 * checked. Rows start "checking" and are never "ready" until a check says so;
 * a network failure is its own state and is not counted as ready.
 */
export function useChecks(run: Run | null): {
  results: Record<number, CheckResult>;
  recheck: (index?: number) => void;
  running: boolean;
} {
  const [results, setResults] = useState<Record<number, CheckResult>>({});
  const [running, setRunning] = useState(false);
  const seq = useRef(0);
  const runKey = run ? `${run.id.toString()}:${run.entries.length}:${run.status}` : "";

  const execute = useCallback(
    async (only?: number) => {
      if (!run) return;
      const mine = ++seq.current;
      const targets = run.entries.filter((e) => e.status === "pending" && (only === undefined || e.index === only));
      setRunning(true);
      setResults((prev) => {
        const next = only === undefined ? {} : { ...prev };
        for (const e of targets) next[e.index] = { status: "checking" };
        return next;
      });
      await Promise.all(
        targets.map(async (entry) => {
          const result = await checkDestination(entry, { horizonUrl: deployment.horizonUrl });
          if (mine === seq.current) setResults((prev) => ({ ...prev, [entry.index]: result }));
        }),
      );
      if (mine === seq.current) setRunning(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runKey],
  );

  useEffect(() => {
    void execute();
    return () => {
      seq.current++;
    };
  }, [execute]);

  return { results, recheck: (index) => void execute(index), running };
}
