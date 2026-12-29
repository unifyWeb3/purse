import { Link, useLocation } from "react-router-dom";
import { deployment } from "../deployment";
import { Brand, Foot, Frame } from "./Frame";
import { Icon } from "./icons";

/** A receipt or a claim page: a document, with one way back and no navigation. */
export function DocumentLayout() {
  // The claim page has a stricter content policy (vercel.json), so leaving it loads the next page afresh.
  const claim = useLocation().pathname.startsWith("/c/");
  return (
    <Frame
      kind="document"
      top={
        <>
          <div className="ribbon thin" />
          <header className="topbar">
            <div className="wrap">
              <Brand reload={claim} />
              <span className="tag">{deployment.network}</span>
              <span className="spacer" />
              <Link className="back no-print" to={claim ? "/" : "/app"} reloadDocument={claim}><Icon name="back" />Back to Purse</Link>
            </div>
          </header>
        </>
      }
      bottom={<Foot says="Stellar testnet only. No real money." />}
    />
  );
}
