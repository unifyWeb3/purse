import { useEffect, useRef, type ReactNode } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { deployedContractId } from "../deployment";
import { PageBoundary } from "./PageBoundary";
import { PurseMark } from "./PurseMark";
import { ContractLink } from "./ui";
import { WalletDialog } from "./WalletDialog";

export const DOCS = "https://github.com/unifyWeb3/purse#readme";

/** What every frame has: the skip link, the page, and the wallet list. `top` stands before the page, `bottom` after it. */
export function Frame({ kind, top, bottom }: { kind: "app" | "site" | "document"; top: ReactNode; bottom: ReactNode }) {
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
  return (
    <div className={`frame ${kind}`}>
      <a className="skip" href="#main">Skip to content</a>
      {top}
      <main id="main" ref={main} tabIndex={-1}>
        <div className="wrap"><PageBoundary key={pathname}><Outlet /></PageBoundary></div>
      </main>
      {bottom}
      <WalletDialog />
    </div>
  );
}

/** `reload` loads the next page afresh, for a page with a stricter content policy (vercel.json). */
export function Brand({ reload }: { reload?: boolean }) {
  return <Link to="/" className="brand" reloadDocument={reload}><PurseMark />Purse</Link>;
}

/** The quiet last line. The licences link is a duty of the packages we ship. PayBar watches `.footer`. */
export function Foot({ says, docs }: { says: string; docs?: boolean }) {
  return (
    <footer className="footer">
      <div className="wrap">
        <span>{says}</span>
        <span>Contract <ContractLink id={deployedContractId()} /></span>
        <a href="/licenses.txt">Licences</a>
        {docs ? <a href={DOCS} target="_blank" rel="noreferrer noopener">Docs</a> : null}
      </div>
    </footer>
  );
}
