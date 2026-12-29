import { Link } from "react-router-dom";
import { Brand, Foot, Frame } from "./Frame";
import { MenuSheet } from "./MenuSheet";

const LINKS = [
  { to: "/lock", text: "Be a judge" },
  { to: "/receive", text: "Receive a prize" },
  { to: "/rate", text: "Check a rate" },
  { to: "/proof", text: "Proof" },
];

const links = LINKS.map((l) => <Link key={l.to} to={l.to}>{l.text}</Link>);

/** The front page's frame: four links and one button. */
export function SiteLayout() {
  return (
    <Frame
      kind="site"
      top={
        <>
          <div className="ribbon thin" />
          <header className="topbar">
            <div className="wrap">
              <Brand />
              <span className="spacer" />
              <nav className="site-nav" aria-label="Main">{links}</nav>
              <MenuSheet><nav className="menu-links" aria-label="Main">{links}</nav></MenuSheet>
              <Link className="btn" to="/app">Open app</Link>
            </div>
          </header>
        </>
      }
      bottom={<Foot says="Stellar testnet only. No real money." docs />}
    />
  );
}
