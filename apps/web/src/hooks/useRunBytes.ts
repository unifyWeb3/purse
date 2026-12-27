import { useEffect, useState } from "react";
import type { Run } from "@purse/client";
import { getPurseClient } from "../lib/client";

/** The run's stored size, read only while a prize waits for its winner. Undefined until, or unless, it is known. */
export function useRunBytes(run: Pick<Run, "id" | "entries">): number | undefined {
  const [bytes, setBytes] = useState<number>();
  const waiting = run.entries.some((e) => e.status === "held");
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    getPurseClient().getRunBytes(run.id).then((n) => live && setBytes(n), () => undefined);
    return () => {
      live = false;
    };
  }, [run.id, waiting]);
  return waiting ? bytes : undefined;
}
