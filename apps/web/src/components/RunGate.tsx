import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import { useRun } from "../hooks/data";
import { parseRunIdParam } from "../lib/client";
import { NotLive } from "./Layout";
import { Notice, SkeletonRows } from "./ui";

/** Loads a run by URL param and renders every non-success state. `skeleton` is drawn while it loads, in the shape of the page. */
export function RunGate({ param, children, skeleton }: { param: string | undefined; children: (run: Run, reload: () => void) => ReactNode; skeleton?: ReactNode }) {
  const runId = parseRunIdParam(param);
  const { load, reload } = useRun(runId);

  if (runId === null) return <NoRun />;
  if (load.state === "loading") return <>{skeleton ?? <><h1 className="sr-only">Loading the run</h1><SkeletonRows rows={5} /></>}</>;
  if (load.state === "undeployed") return <NotLive />;
  if (load.state === "error") {
    return (
      <div className="stack">
        <h1 className="big">Run {runId.toString()} can't be shown right now</h1>
        <Notice tone="warn" title="Stellar testnet didn't answer" action={<button type="button" className="btn primary" onClick={reload}>Try again</button>}>
          This says nothing about whether anyone was paid. The run is stored on the network and is unchanged.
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
      <h1 className="big">No run with this number</h1>
      <p className="muted">Check the link, or start from the <Link to="/">front page</Link>.</p>
    </div>
  );
}
