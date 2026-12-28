import { useCallback, useEffect, useRef, useState } from "react";
import type { Run } from "@purse/client";
import { deployment } from "../deployment";
import { checkDestination, type CheckResult } from "../lib/readiness";

function destinationKey(d: Run["entries"][number]["destination"]): string {
  switch (d.kind) {
    case "wallet":
      return `w:${d.address}`;
    case "muxed":
      return `m:${d.address}:${d.id.toString()}`;
    case "claim":
      return `c:${d.pubkeyHex}`;
  }
}

/** Answers less than a minute old, shown at once while the address is asked about again. */
const recent = new Map<string, { result: CheckResult; at: number }>();
const FRESH_MS = 60_000;
function lastAnswer(destination: Run["entries"][number]["destination"]): CheckResult | undefined {
  const hit = destination.kind === "claim" ? undefined : recent.get(destinationKey(destination));
  return hit && Date.now() - hit.at < FRESH_MS ? hit.result : undefined;
}

export function checksKey(run: Pick<Run, "id" | "entries">): string {
  const waiting = run.entries.filter((e) => e.status === "pending");
  return `${run.id.toString()}:${waiting.map((e) => `${e.index}/${destinationKey(e.destination)}/${e.deadline}`).join("|")}`;
}

/**
 * Per-entry address check for a run. Only entries still waiting to be paid are
 * checked. Rows start "checking" and are never "ready" until a check says so;
 * a network failure is its own state and is not counted as ready. Moving to the next page shows the
 * answers from the last one at once, and `running` stays true until they have been confirmed.
 */
export function useChecks(run: Run | null): {
  results: Record<number, CheckResult>;
  recheck: (index?: number) => void;
  running: boolean;
} {
  const [results, setResults] = useState<Record<number, CheckResult>>({});
  const [running, setRunning] = useState(false);
  const seq = useRef(0);
  // The key covers the winners still to be paid, so fixing an address or finishing a payment round
  // checks them again. Another winner claiming a prize doesn't: it would close a form being filled in.
  const runKey = run ? checksKey(run) : "";

  const execute = useCallback(
    async (only?: number, asked = false) => {
      if (!run) return;
      const mine = ++seq.current;
      const targets = run.entries.filter((e) => e.status === "pending" && (only === undefined || e.index === only));
      setRunning(true);
      setResults((prev) => {
        const next = only === undefined ? {} : { ...prev };
        for (const e of targets) next[e.index] = (asked ? undefined : lastAnswer(e.destination)) ?? { status: "checking" };
        return next;
      });
      await Promise.all(
        targets.map(async (entry) => {
          const result = await checkDestination(entry, { horizonUrl: deployment.horizonUrl });
          if (result.status !== "error") recent.set(destinationKey(entry.destination), { result, at: Date.now() });
          if (mine === seq.current) setResults((prev) => ({ ...prev, [entry.index]: result }));
        }),
      );
      if (mine === seq.current) setRunning(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runKey],
  );

  /** Answers about an earlier list are dropped. */
  const forget = useCallback(() => {
    seq.current++;
  }, []);
  useEffect(() => {
    void execute();
    return forget;
  }, [execute, forget]);

  return { results, recheck: (index) => void execute(index, true), running };
}
