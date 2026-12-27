import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import { useRun } from "../hooks/data";
import { parseRunIdParam } from "../lib/client";
import { NotLive } from "./Layout";
import { Notice, SkeletonRows } from "./ui";

/** Loads a run by URL param and renders every non-success state. */
export function RunGate({ param, children }: { param: string | undefined; children: (run: Run, reload: () => void) => ReactNode }) {
  const runId = parseRunIdParam(param);
  const { load, reload } = useRun(runId);

  if (runId === null) return <NoRun />;
  if (load.state === "loading") return <><h1 className="sr-only">Loading the run</h1><SkeletonRows rows={5} /></>;
  if (load.state === "undeployed") return <NotLive />;
  if (load.state === "error") {
    return (
      <div className="stack">
      <h1 className="big">This run can't be shown right now</h1>
      <Notice tone="bad" title="Could not load this run from testnet" action={<button type="button" className="btn" onClick={reload}>Retry</button>}>
        Stellar testnet didn't answer. Try again in a moment.
      </Notice>
      </div>
    );
  }
  if (load.data === null) return <NoRun />;
  return <>{children(load.data, reload)}</>;
}

export function NoRun() {
  return (
    <div className="stack">
      <h1 className="big">No run with this ID</h1>
      <p className="muted">Check the link, or start from the <Link to="/">runs page</Link>.</p>
    </div>
  );
}
