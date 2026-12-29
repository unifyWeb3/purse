import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Notice, useTitle } from "../components/ui";
import { PageHead } from "../components/PageHead";
import { NotLive } from "../components/Layout";
import { demoRunId, isDeploymentReady } from "../deployment";
import { primeRun } from "../hooks/data";
import { getPurseClient } from "../lib/client";
import { DemoApiError } from "../lib/demoApi";
import { demoDraft, demoOpened, startDemo } from "../lib/demoStart";
import { CheckView } from "./Check";

const SLOW_MS = 12_000;

/**
 * The demo opens at once. Saving a run takes the network some seconds, so the visitor reads the
 * list and sees the addresses being checked meanwhile, and lands on the saved run when it is there.
 */
export default function DemoPage() {
  useTitle("Demo payout");
  const navigate = useNavigate();
  const [draft] = useState(demoDraft);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isDeploymentReady()) return;
    let here = true;
    const timer = window.setTimeout(() => here && setSlow(true), SLOW_MS);
    startDemo().then(
      async (runId) => {
        // Read the saved run first, so the next page opens with it instead of an empty frame.
        const run = await getPurseClient().getRun(runId).catch(() => null);
        if (!here) return; // the visitor went elsewhere; the run waits for them
        if (run) primeRun(run);
        demoOpened();
        navigate(`/run/${runId}/check`, { replace: true });
      },
      (e) => here && setError(e instanceof DemoApiError ? e.message : "The demo run couldn't be opened."),
    );
    return () => {
      here = false;
      window.clearTimeout(timer);
    };
  }, [attempt, navigate]);

  const again = useCallback(() => {
    setError(null);
    setSlow(false);
    setAttempt((n) => n + 1);
  }, []);

  const head = <PageHead title="Demo payout" line="A test organizer saves a run that you can pay." />;
  if (!isDeploymentReady() || !draft) return <div className="stack-lg">{head}<NotLive /></div>;
  if (error) {
    return (
      <div className="stack-lg">
        {head}
        <Notice tone="warn" title="The demo didn't start" action={<button type="button" className="btn primary" onClick={again}>Try again</button>}>
          <p>{error}</p>
          <p>Meanwhile, <Link to={`/r/${demoRunId()}`}>read a finished demo receipt</Link>.</p>
        </Notice>
      </div>
    );
  }
  return <CheckView run={draft} reload={() => undefined} saving={slow ? "slow" : "now"} />;
}
