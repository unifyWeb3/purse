import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { createDemoRun, DemoApiError } from "../lib/demoApi";
import { rememberClaimLink } from "../lib/claimLinks";
import { recordRunTx } from "../lib/txstore";
import { deployment } from "../deployment";
import { deployedContractId } from "../deployment";
import { PageBoundary } from "./PageBoundary";
import { ContractLink, Notice } from "./ui";
import { WalletDialog } from "./WalletDialog";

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

/** A coin purse with its clasp shut. */
function PurseMark() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true">
      <path d="M3 12h22l-1.6 9.2A5 5 0 0 1 18.5 25h-9a5 5 0 0 1-4.9-3.8z" fill="var(--ink)" />
      <path d="M3.8 12C4.6 7.6 8.8 5 14 5s9.4 2.6 10.2 7" fill="none" stroke="var(--ink)" strokeWidth="2.4" />
      <circle cx="12.2" cy="4" r="2" fill="var(--ink)" /><circle cx="15.8" cy="4" r="2" fill="var(--ink)" />
    </svg>
  );
}

export function Layout() {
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
  // The winner's page has one job, so it leaves out the organizer's navigation. It also has a
  // stricter content policy (vercel.json), so leaving it loads the next page afresh.
  const winner = pathname.startsWith("/c/");
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="wrap">
          <Link to="/" className="brand" reloadDocument={winner}><PurseMark />Purse</Link>
          <span className="tag">{deployment.network}</span>
          <span className="spacer" />
          {winner ? null : (
            <nav className="actions" aria-label="Main">
              {deployment.demoRunId ? <Link to={`/r/${deployment.demoRunId}`} className="wide-only">Example receipt</Link> : null}
              <Link to="/new" className="btn on-band">New run</Link>
            </nav>
          )}
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        <div className="wrap"><PageBoundary key={pathname}><Outlet /></PageBoundary></div>
      </main>
      <footer className="footer">
        <div className="wrap">
          <span>Stellar testnet only. No real money.</span>
          <span>Contract <ContractLink id={deployedContractId()} /></span>
          <a href="/licenses.txt">Licences</a>
        </div>
      </footer>
      <WalletDialog />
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
