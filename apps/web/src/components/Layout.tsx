import { useEffect, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { deployment } from "../deployment";
import { deployedContractId } from "../deployment";
import { PageBoundary } from "./PageBoundary";
import { ContractLink, Notice } from "./ui";
import { WalletDialog } from "./WalletDialog";

/** A coin purse with its clasp shut. */
function PurseMark() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true">
      <path d="M3 12h22l-1.6 9.2A5 5 0 0 1 18.5 25h-9a5 5 0 0 1-4.9-3.8z" fill="#e0563a" stroke="var(--ink)" strokeWidth="1.4" />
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
      <div className="ribbon thin" />
      <header className="topbar">
        <div className="wrap">
          <Link to="/" className="brand" reloadDocument={winner}><PurseMark />Purse</Link>
          <span className="tag">{deployment.network}</span>
          <span className="spacer" />
          {winner ? null : (
            <nav className="actions" aria-label="Main">
              {deployment.demoRunId ? <Link to={`/r/${deployment.demoRunId}`} className="wide-only">Example receipt</Link> : null}
              <Link to="/new" className="btn">New run</Link>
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
