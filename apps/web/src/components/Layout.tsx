import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createDemoRun, DemoApiError } from "../lib/demoApi";
import { rememberClaimLink } from "../lib/claimLinks";
import { recordRunTx } from "../lib/txstore";
import { deployment } from "../deployment";
import { contractExplorerUrl } from "../lib/explorer";
import { deployedContractId } from "../deployment";
import { Notice } from "./ui";

/** Creates a fresh unpaid demo run through /api/demo and opens its address check. */
export function TryDemoButton({ primary = true, label = "Try a fresh demo run" }: { primary?: boolean; label?: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const created = await createDemoRun();
      rememberClaimLink(created.runId, created.claimIndex, created.claimLink);
      if (created.createTxHash) recordRunTx(created.runId, created.createTxHash);
      navigate(`/run/${created.runId.toString()}/check`);
    } catch (e) {
      setError(e instanceof DemoApiError ? e.message : "The demo request didn't go through. Try again.");
      setBusy(false);
    }
  }

  return (
    <span className="stack" style={{ display: "inline-block" }}>
      <button type="button" className={`btn${primary ? " primary" : ""}`} onClick={start} disabled={busy}>
        {busy ? "Creating demo run…" : label}
      </button>
      {error ? (
        <span className="err" role="alert" style={{ display: "block", maxWidth: 360 }}>
          {error}
        </span>
      ) : null}
    </span>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const contract = deployedContractId();
  const url = contractExplorerUrl(contract);
  return (
    <>
      <header className="topbar">
        <div className="wrap">
          <Link to="/" className="brand">Purse</Link>
          <span className="tag">{deployment.network}</span>
          <span className="spacer" />
          <nav className="actions" aria-label="Main">
            <TryDemoButton primary={false} label="Try the demo run" />
            <Link to="/new" className="btn">New run</Link>
          </nav>
        </div>
      </header>
      <main>
        <div className="wrap">{children}</div>
      </main>
      <footer className="footer">
        <div className="wrap">
          <span>Testnet only · no real money · <a href="/licenses.txt">Licences</a></span>
          <span>
            Contract:{" "}
            {contract && url ? (
              <a href={url} target="_blank" rel="noreferrer noopener" className="mono">{contract}</a>
            ) : (
              <span>unavailable (not deployed yet)</span>
            )}
          </span>
        </div>
      </footer>
    </>
  );
}

export function NotLive() {
  return (
    <Notice tone="warn" title="Purse isn't live on testnet yet.">
      The contract hasn't been deployed, so there is nothing to read. Nothing on this page is made up.
    </Notice>
  );
}
