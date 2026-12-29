import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import { useRun } from "../hooks/data";
import { parseRunIdParam } from "../lib/client";
import { NotLive } from "./Layout";
import { PageHead } from "./PageHead";
import { Notice, SkeletonRows, TabTitle } from "./ui";

/** Loads a run by URL param and renders every non-success state. `skeleton` is drawn while it loads, in the shape of the page. */
export function RunGate({ param, children, skeleton }: { param: string | undefined; children: (run: Run, reload: () => void) => ReactNode; skeleton?: ReactNode }) {
  const runId = parseRunIdParam(param);
  const { load, reload } = useRun(runId);

  if (runId === null) return <NoRun />;
  if (load.state === "loading") return <><TabTitle title={`Run ${runId}`} />{skeleton ?? <><h1 className="sr-only">Loading the run</h1><SkeletonRows rows={5} /></>}</>;
  if (load.state === "undeployed") return <NotLive />;
  if (load.state === "error") {
    return (
      <div className="stack-lg">
        <TabTitle title={`Run ${runId} can't be shown`} />
        <PageHead title={`Run ${runId} can't be shown right now`} line="The run is stored on the network and is unchanged." />
        <Notice tone="warn" title="Stellar testnet didn't answer" action={<button type="button" className="btn primary" onClick={reload}>Try again</button>}>
          This says nothing about whether anyone was paid.
        </Notice>
      </div>
    );
  }
  if (load.data === null) return <NoRun />;
  return <>{children(load.data, reload)}</>;
}

export function NoRun() {
  return <><TabTitle title="No run with this number" /><PageHead title="No run with this number" line={<>Check the link, or go <Link to="/app">home</Link>.</>} /></>;
}
