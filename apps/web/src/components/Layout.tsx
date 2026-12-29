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
  const example = deployment.demoRunId ? `/r/${deployment.demoRunId}` : null;
  // The pages of a payout (/run/...) belong to "Pay winners".
  const links: { to: string; text: string; current: boolean; /** How it leaves a narrow screen; the footer has it then. */ narrow?: string }[] = [
    { to: "/new", text: "Pay winners", current: pathname === "/new" || pathname.startsWith("/run/") },
    { to: "/lock", text: "Lock prizes", current: pathname === "/judge" || pathname === "/lock" || pathname.startsWith("/lock/") },
    { to: "/receive", text: "Receive", current: pathname === "/receive" },
    { to: "/rate", text: "Check a rate", current: pathname === "/rate" },
    { to: "/address", text: "Address check", current: pathname === "/address", narrow: "nav-wide" },
    { to: "/proof", text: "Proof", current: pathname === "/proof", narrow: "nav-wide" },
    ...(example ? [{ to: example, text: "Example receipt", current: pathname === example, narrow: "nav-wide" }] : []),
  ];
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
            <nav className="nav" aria-label="Main">
              {links.map((l) => (
                <Link key={l.to} to={l.to} className={l.narrow} aria-current={l.current ? "page" : undefined}>{l.text}</Link>
              ))}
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
          {winner ? null : <Link to="/proof">Proof</Link>}
          {winner ? null : <Link to="/address" className="foot-example">Address check</Link>}
          {example ? <Link to={example} className="foot-example">Example receipt</Link> : null}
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
