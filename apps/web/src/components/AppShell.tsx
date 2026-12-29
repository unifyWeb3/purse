import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { deployment } from "../deployment";
import { useWallet } from "../hooks/useWallet";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { formatXlmRounded, shortAddress } from "../lib/format";
import { Brand, DOCS, Foot, Frame } from "./Frame";
import { Icon, type IconName } from "./icons";
import { MenuSheet } from "./MenuSheet";

type Funds = ReturnType<typeof useWalletFunds>["funds"];
type Item = { to: string; text: string; icon: IconName; /** Pages below this address that count as this one. */ under?: string };

const example = deployment.demoRunId ? `/r/${deployment.demoRunId}` : null;

export const GROUPS: { title?: string; items: Item[] }[] = [
  { items: [{ to: "/app", text: "Home", icon: "home" }] },
  {
    title: "Prizes",
    items: [
      // The pages of a payout belong to "Pay winners".
      { to: "/new", text: "Pay winners", icon: "pay", under: "/run/" },
      { to: "/lock", text: "Lock prizes", icon: "lock", under: "/lock/" },
      { to: "/judge", text: "Judge", icon: "judge" },
    ],
  },
  { title: "Winners", items: [{ to: "/receive", text: "Receive", icon: "receive" }] },
  {
    title: "Check",
    items: [
      { to: "/rate", text: "Check a rate", icon: "rate" },
      { to: "/address", text: "Address check", icon: "address" },
      { to: "/proof", text: "Proof", icon: "proof" },
      ...(example ? [{ to: example, text: "Example receipt", icon: "receipt" as const }] : []),
    ],
  },
];

const network = deployment.network.charAt(0).toUpperCase() + deployment.network.slice(1);

/** The app's frame: a sidebar on a wide screen, and the same list behind "Menu" on a narrow one. */
export function AppShell() {
  const wallet = useWallet();
  const { funds, refresh } = useWalletFunds(wallet.address);
  const { pathname } = useLocation();
  // Money moves while the app is open, so the balance beside the address is read again.
  useEffect(() => {
    if (!wallet.address) return;
    const again = () => document.visibilityState === "visible" && refresh();
    again();
    const timer = window.setInterval(again, 20_000);
    return () => window.clearInterval(timer);
  }, [wallet.address, pathname, refresh]);
  const nav = <AppNav funds={funds} />;
  return (
    <Frame
      kind="app"
      top={
        <>
          <aside className="sidebar">
            <Brand />
            {nav}
          </aside>
          <header className="appbar">
            <Brand />
            <span className="appbar-network">{network}</span>
            <MenuSheet>{nav}</MenuSheet>
          </header>
        </>
      }
      bottom={<Foot says="Test money only." />}
    />
  );
}

function AppNav({ funds }: { funds: Funds }) {
  const { pathname } = useLocation();
  const { address, busy, error, connect } = useWallet();
  const id = useId();
  const account = useRef<HTMLDivElement>(null);
  // Only the button that was pressed says why it failed; a page's own button says it there.
  const [asked, setAsked] = useState(false);
  async function onConnect() {
    setAsked(true);
    // The button is gone once connected, so the keyboard goes to what replaced it.
    if (await connect()) requestAnimationFrame(() => account.current?.focus());
  }
  return (
    <nav className="side-nav" aria-label="Main">
      <div className="side-scroll">
        {GROUPS.map((group, i) => (
          <div className="side-group" key={group.title ?? i}>
            {group.title ? <p className="side-title" id={`${id}-${i}`}>{group.title}</p> : null}
            <ul className="plain-list" aria-labelledby={group.title ? `${id}-${i}` : undefined}>
              {group.items.map((item) => (
                <li key={item.to}>
                  <Link className="side-row" to={item.to} aria-current={pathname === item.to || (item.under && pathname.startsWith(item.under)) ? "page" : undefined}>
                    <Icon name={item.icon} />
                    {item.text}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="side-bottom">
        <WalletRow ref={account} address={address} funds={funds} busy={busy} error={asked ? error : null} onConnect={onConnect} />
        <p className="side-row side-plain"><Icon name="network" />{network}</p>
        <a className="side-row" href={DOCS} target="_blank" rel="noreferrer noopener"><Icon name="docs" />Docs</a>
      </div>
    </nav>
  );
}

/** Never shows a balance it didn't read: a wallet that can't be read says so, and isn't zero. */
export function WalletRow({ address, funds, busy, error, onConnect, ref }: { address: string | null; funds: Funds; busy: boolean; error: string | null; onConnect: () => void; ref?: React.Ref<HTMLDivElement> }) {
  if (address === null) {
    return (
      <>
        <button type="button" className="side-row" onClick={onConnect} disabled={busy}>
          <Icon name="wallet" />
          {busy ? "Connecting…" : "Connect wallet"}
        </button>
        {error ? <p className="side-error err" role="alert">{error}</p> : null}
      </>
    );
  }
  return (
    <div className="side-row side-plain" ref={ref} tabIndex={-1}>
      <Icon name="wallet" />
      <span className="side-wallet">
        <span className="sr-only">Connected wallet </span>
        <span className="mono" title={address}>{shortAddress(address, 4, 4)}</span>
        <span className="muted num">
          {funds?.state === "ready" ? `${formatXlmRounded(funds.spendable)} XLM` : funds?.state === "missing" ? "not on testnet yet" : funds?.state === "unavailable" ? "balance unavailable" : "reading…"}
        </span>
      </span>
    </div>
  );
}
