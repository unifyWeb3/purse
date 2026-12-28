import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AskForPrize } from "../components/AskForPrize";
import { ShutPurse } from "../components/Purse";
import { QrCode } from "../components/QrCode";
import { Chip, CopyButton, Notice, Skeleton, TxLink, useTitle } from "../components/ui";
import { useIncoming, type Incoming, type ReceivedPrize } from "../hooks/useIncoming";
import { useWallet } from "../hooks/useWallet";
import { parseAddressInput } from "../lib/address";
import { readClaimLink } from "../lib/claimPaste";
import { runName } from "../lib/entryView";
import { receiptPath } from "../lib/explorer";
import { formatUsdCents, formatUtcDateTime, formatXlm, formatXlmRounded, shortAddress } from "../lib/format";
import { LOOK_BACK } from "../lib/incoming";
import { matchRequests, sentRequests } from "../lib/request";

export default function ReceivePage() {
  useTitle("Receive a prize");
  return (
    <div className="stack-xl">
      <section className="receive-hero">
        <div className="stack">
          <h1 className="big">Been sent a prize?</h1>
          <p className="lead">Paste the claim link you were sent. You don't need a wallet, an account or any XLM.</p>
          <OpenClaimLink />
        </div>
        <ShutPurse className="receive-art" />
      </section>

      <section aria-labelledby="how-h">
        <h2 id="how-h" className="h2">How a winner gets paid</h2>
        <ol className="steps three">
          <li><h3>1. The organizer lists you</h3><p>With your Stellar address, or with a claim link when you have none. Nothing is paid yet.</p></li>
          <li><h3>2. They pay in one go</h3><p>Your dollars become XLM at the midpoint of two live prices, read in the payment itself. If the prices can't be trusted, nobody is paid.</p></li>
          <li><h3>3. It's yours</h3><p>An address receives it at once. With a link, you claim into a new passkey account or your own wallet. The public receipt shows the amount and the rate.</p></li>
        </ol>
      </section>

      <MyWallet />
    </div>
  );
}

function OpenClaimLink() {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  function open(text: string) {
    const link = readClaimLink(text);
    if (!link.ok) return setProblem(link.problem);
    // A full page load, not a move inside the app: claim pages have a stricter content policy.
    window.location.assign(link.path);
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        open(value);
      }}
    >
      <div className="field">
        <label htmlFor="claim-link">Your claim link</label>
        <input id="claim-link" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://purse-lime.vercel.app/c/1234/0#S…" value={value} aria-invalid={problem ? true : undefined} aria-describedby="claim-link-help" onChange={(e) => { setValue(e.target.value); setProblem(null); }} />
        <span id="claim-link-help" className={problem ? "err" : "hint"} role={problem ? "alert" : undefined}>{problem ?? "Whoever has this link can claim the prize, so keep it to yourself. Purse doesn't store it."}</span>
      </div>
      <button type="submit" className="btn primary">Open my prize</button>
    </form>
  );
}

/** Prizes paid straight to a wallet, read from the network, and requests for more. */
function MyWallet() {
  const wallet = useWallet();
  const { hash } = useLocation();
  const inLink = parseAddressInput(decodeURIComponent(hash.slice(1)));
  const [typed, setTyped] = useState(inLink.ok ? hash.slice(1) : "");
  const [address, setAddress] = useState<string | null>(inLink.ok ? inLink.destination.address : null);
  const [problem, setProblem] = useState<string | null>(null);
  const [requests, setRequests] = useState(sentRequests);
  const { incoming, look } = useIncoming(address);

  function show(text: string) {
    const parsed = parseAddressInput(text);
    if (!parsed.ok) return setProblem("Enter a Stellar address that starts with G or M.");
    setProblem(null);
    setAddress(parsed.destination.address);
    // Kept in the address bar only, so a reload or a bookmark comes back to it.
    window.history.replaceState(window.history.state, "", `#${parsed.destination.address}`);
  }

  return (
    <section aria-labelledby="mine-h" className="receive-grid">
      <div className="panel">
        <div className="panel-body stack">
          <h2 id="mine-h" className="h2">Paid to your own wallet</h2>
          {address === null ? (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); show(typed); }}>
              <p>See the prizes an address has received, and watch new ones arrive. Anyone can look: it's all public.</p>
              <div className="field">
                <label htmlFor="my-address">Your Stellar address</label>
                <input id="my-address" type="text" className="mono" autoComplete="off" spellCheck={false} placeholder="G… or M…" value={typed} aria-invalid={problem ? true : undefined} aria-describedby="my-address-help" onChange={(e) => { setTyped(e.target.value); setProblem(null); }} />
                <span id="my-address-help" className={problem ? "err" : "hint"} role={problem ? "alert" : undefined}>{problem ?? "Or connect a wallet and Purse reads it from there."}</span>
              </div>
              <div className="row">
                <button type="submit" className="btn">Show my prizes</button>
                <button type="button" className="btn" disabled={wallet.busy} onClick={() => void wallet.connect().then((a) => a && show(a))}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>
              </div>
              {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}
            </form>
          ) : (
            <Received address={address} incoming={incoming} requests={requests} look={look} onOther={() => { setAddress(null); setTyped(""); window.history.replaceState(window.history.state, "", window.location.pathname); }} />
          )}
        </div>
      </div>
      <div className="panel">
        <div className="panel-body stack">
          <h2 className="h2">Ask for a prize</h2>
          <p>Won something with a dollar amount? Send the organizer a link that fills in their list for you.</p>
          <AskForPrize address={address ?? ""} onMade={(to) => { setRequests(sentRequests()); show(to); look(); }} />
        </div>
      </div>
    </section>
  );
}

const PAGE = 8;

function Received({ address, incoming, requests, look, onOther }: { address: string; incoming: Incoming; requests: ReturnType<typeof sentRequests>; look: () => void; onOther: () => void }) {
  const [qr, setQr] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const mine = requests.filter((r) => {
    const parsed = parseAddressInput(r.address);
    return parsed.ok && parsed.destination.address === address;
  });
  const prizes = incoming.state === "ready" ? incoming.prizes : [];
  // The prizes there when the list first loaded just sit there. One that arrives later settles in, once.
  const prizeKey = (p: ReceivedPrize, i: number) => `${p.txHash}-${i}`;
  const [firstSeen, setFirstSeen] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (incoming.state === "ready" && firstSeen === null) setFirstSeen(new Set(incoming.prizes.map(prizeKey)));
  }, [incoming, firstSeen]);
  const waiting = matchRequests(mine, prizes).filter((m) => m.paid === null);
  return (
    <>
      <div>
        <p className="muted">This wallet can spend</p>
        <div className="figure num">
          {incoming.state === "ready" ? (incoming.funds.state === "ready" ? <>{formatXlmRounded(incoming.funds.spendable)} <span className="unit">XLM</span></> : <>0.00 <span className="unit">XLM</span></>) : incoming.state === "loading" ? <Skeleton width={220} height={44} /> : <span className="muted unit">unavailable</span>}
        </div>
        {incoming.state === "ready" && incoming.funds.state === "missing" ? <p className="caution">This address isn't on Stellar testnet yet, so it can't be paid. Its first test XLM creates it.</p> : null}
        <div className="row">
          <span className="mono own-address" title={address}>{shortAddress(address)}</span>
          <CopyButton text={address} label="Copy address" />
          <button type="button" className="btn small" aria-expanded={qr} onClick={() => setQr((q) => !q)}>{qr ? "Hide QR code" : "QR code"}</button>
          <button type="button" className="btn link small other-address" onClick={onOther}>Another address</button>
        </div>
        {qr ? <QrCode text={address} label={`QR code of ${address}`} /> : null}
      </div>

      {waiting.length > 0 ? (
        <div>
          <h3 className="h3">Requests, not paid yet</h3>
          <ul className="plain-list money-list">
            {waiting.map(({ request }) => (
              <li key={request.at}>
                <span><strong>{request.label}</strong><span className="block small muted">Asked {formatUtcDateTime(request.at)}{request.note ? `. ${request.note}` : ""}</span></span>
                <span className="amount"><strong className="num">{formatUsdCents(BigInt(request.cents))}</strong><Chip tone="muted">Waiting for the organizer</Chip></span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div>
        <h3 className="h3">Prizes received</h3>
        <div role="status" className="sr-only">{incoming.state === "ready" ? `${prizes.length} prizes received` : ""}</div>
        {incoming.state === "loading" ? (
          <ul className="plain-list money-list" aria-label="Loading">{[0, 1, 2].map((i) => <li key={i}><span className="grow"><Skeleton width="60%" height={20} /><Skeleton width="40%" height={16} /></span><Skeleton width={96} height={20} /></li>)}</ul>
        ) : incoming.state === "error" ? (
          <Notice tone="warn" title="Stellar testnet didn't answer" action={<button type="button" className="btn" onClick={look}>Try again</button>}>This says nothing about what was paid.</Notice>
        ) : prizes.length === 0 ? (
          <p className="muted">None yet among this address's last {LOOK_BACK} payments. This list looks again every few seconds. To be paid, send the organizer your address or a request link.</p>
        ) : (
          <>
            {/* One payment can hold several prizes for the same address, so the place in the list is part of the key. */}
            <ul className="plain-list money-list">{prizes.slice(0, shown).map((p, i) => <PrizeRow key={prizeKey(p, i)} prize={p} arrive={firstSeen !== null && !firstSeen.has(prizeKey(p, i))} />)}</ul>
            {prizes.length > shown ? <button type="button" className="btn gap-top" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, prizes.length - shown)} more of {prizes.length}</button> : null}
          </>
        )}
      </div>
    </>
  );
}

function PrizeRow({ prize: p, arrive }: { prize: ReceivedPrize; arrive: boolean }) {
  return (
    <li className={arrive ? "arrive" : undefined}>
      <span>
        <strong>{p.label ?? `Prize in run ${p.runId}`}</strong>
        <span className="block small muted">{p.run ? runName(p.run) : `Run ${p.runId}`}, {formatUtcDateTime(p.at)}</span>
        <span className="block small"><Link to={receiptPath(p.runId)}>Receipt</Link> <TxLink hash={p.txHash} label="Transaction ↗" /></span>
      </span>
      <span className="amount">
        <strong className="num in">+{formatXlm(p.stroops)} XLM</strong>
        <span className="small muted num">{p.cents !== null ? formatUsdCents(p.cents) : ""}</span>
        <Chip tone="ok">{p.how === "claimed" ? "Claimed" : "Paid"}</Chip>
      </span>
    </li>
  );
}
