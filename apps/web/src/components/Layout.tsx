import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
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
      setError(e instanceof DemoApiError ? e.message : "The demo run couldn't be opened. Try again.");
      setBusy(false);
    }
  }

  return (
    <span className="stack block">
      <button type="button" className={`btn${primary ? " primary" : ""}`} onClick={start} disabled={busy}>
        {busy ? "Creating demo run…" : label}
      </button>
      {error ? (
        <span className="err block" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const contract = deployedContractId();
  const url = contractExplorerUrl(contract);
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  // After moving to another page, start a keyboard or screen reader at its content.
  useEffect(() => {
    if (first.current) first.current = false;
    else {
      window.scrollTo({ top: 0 });
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname]);
  const winner = pathname.startsWith("/c/");
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="wrap">
          <Link to="/" className="brand">Purse</Link>
          <span className="tag">{deployment.network}</span>
          <span className="spacer" />
          {winner ? null : (
            <nav className="actions" aria-label="Main">
              {pathname === "/" ? null : <span className="wide-only"><TryDemoButton primary={false} label="Try the demo" /></span>}
              <Link to="/new" className="btn">New run</Link>
            </nav>
          )}
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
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
