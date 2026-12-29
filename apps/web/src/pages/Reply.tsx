import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { BackLink, Chip, Notice, TxLink, useTitle } from "../components/ui";
import { PageHead, type How } from "../components/PageHead";
import { PageSkeleton } from "../components/Skeletons";
import { useSetAddress } from "../hooks/useSetAddress";
import { useWallet } from "../hooks/useWallet";
import { addressText, judgeReply, parseReply, type AddressReply, type ReplyVerdict } from "../lib/addressReply";
import { parseEntryIndexParam } from "../lib/client";
import { isDemoRun } from "../lib/demoRuns";
import { entryStatus, runName } from "../lib/entryView";
import { receiptPath } from "../lib/explorer";
import { formatUsdCents, formatUtcDeadline, shortAddress } from "../lib/format";
import { checkDestination, type CheckResult } from "../lib/readiness";

const TITLE = "A winner's address";

const HOW: How = {
  steps: [
    { title: "The winner signed this reply", text: "With their claim link, before being paid." },
    { title: "This site checks the address", text: "It blocks known exchange addresses and accounts that don't exist." },
    { title: "You approve it, or not", text: "Your wallet signs the change. Nobody is paid by it." },
  ],
};

function Refused({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="stack-lg">
      <PageHead title={TITLE} line="This reply can't be used." />
      <Notice tone="warn" title={title}>{children}</Notice>
    </div>
  );
}

const UNREADABLE = "The link is incomplete or was changed on the way. Ask the winner to copy the whole reply link again.";

/** Why this reply can't be used. Each reason says what the organizer can do instead. */
function whyNot(verdict: Exclude<ReplyVerdict, "ok">, run: Run, entry: Entry | undefined): { title: string; text: ReactNode } {
  switch (verdict) {
    case "no-prize":
      return { title: "This reply doesn't belong to this run", text: UNREADABLE };
    case "not-signed":
      return { title: "This reply can't be trusted", text: "It wasn't signed with this prize's claim link. It may have been altered, or meant for another prize, or you replaced the winner's link after they answered. Don't use the address in it. Send the winner their current claim link and ask for a new reply." };
    case "done":
      return { title: "This address is already set", text: <>The prize goes to it when you pay. <Link to={`/run/${run.id}/check`}>Check addresses</Link>.</> };
    case "has-address":
      return { title: "This prize already goes to another address", text: <>It no longer has a claim link, so a reply can't change it. If the winner wants a different address, <Link to={`/run/${run.id}/check`}>change it yourself</Link> after asking them.</> };
    case "too-late":
      return { title: "It's too late to change this prize", text: <>Its status is: {entry ? entryStatus(entry, run.receipts.length > 0).label.toLowerCase() : "unknown"}. {entry?.status === "held" ? "The winner can still claim it with their link, into any wallet." : ""} <Link to={receiptPath(run.id)}>Open the receipt</Link>.</> };
  }
}

/** The organizer sees whose prize it is, where it goes now and where the winner wants it, and signs the change or doesn't. */
export function ReplyView({ run, index, reply, reload }: { run: Run; index: number; reply: AddressReply; reload: () => void }) {
  const entry = run.entries[index] as Entry | undefined;
  const [approved, setApproved] = useState<string | null>(null);
  const verdict = judgeReply(run, index, reply);
  if (approved !== null && entry) {
    return (
      <div className="stack-lg">
        <PageHead title={TITLE} line="The address is changed." />
        <Notice tone="ok" title={`${entry.label}'s prize now goes to ${shortAddress(reply.address)}`} action={<Link to={`/run/${run.id}/check`} className="btn primary">Go on to pay</Link>}>
          Their claim link no longer works. The change is on the network: <TxLink hash={approved} />
        </Notice>
      </div>
    );
  }
  if (verdict !== "ok" || !entry) {
    const { title, text } = whyNot(verdict === "ok" ? "no-prize" : verdict, run, entry);
    return <Refused title={title}>{text}</Refused>;
  }
  return <Approve run={run} entry={entry} reply={reply} onApproved={(hash) => { setApproved(hash); reload(); }} />;
}

function Approve({ run, entry, reply, onApproved }: { run: Run; entry: Entry; reply: AddressReply; onApproved: (txHash: string) => void }) {
  const wallet = useWallet();
  const { busy, setAddress } = useSetAddress(run, entry);
  const [check, setCheck] = useState<CheckResult>({ status: "checking" });
  const [asked, setAsked] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const demo = isDemoRun(run);

  useEffect(() => {
    let live = true;
    setCheck({ status: "checking" });
    void checkDestination({ destination: reply.destination, label: entry.label, deadline: 0 }).then((c) => live && setCheck(c));
    return () => {
      live = false;
    };
  }, [reply, entry.label, asked]);

  async function approve() {
    setError(null);
    const end = await setAddress(reply.destination, reply.address, Array.from(reply.signature, (b) => b.toString(16).padStart(2, "0")).join(""));
    if (end.ok) onApproved(end.txHash);
    else setError(end.message);
  }

  const notOrganizer = !demo && wallet.address !== null && wallet.address !== run.organizer;
  return (
    <div className="stack-lg">
      <PageHead title={TITLE} line={`${entry.label} wants to be paid straight to a wallet.`} how={HOW} />
      <p className="muted">{runName(run)}. This reply was signed with their claim link, so it comes from whoever holds that link.</p>
      <section className="panel" aria-label="The change">
        <div className="panel-body stack">
          <dl className="facts">
            <div><dt>Prize</dt><dd><strong className="num">{formatUsdCents(entry.usdCents)}</strong>, not paid yet</dd></div>
            <div><dt>Goes to now</dt><dd>their claim link, open until {formatUtcDeadline(entry.deadline)}</dd></div>
            <div><dt>Will go to</dt><dd className="mono">{addressText(reply.destination)}</dd></div>
            <div>
              <dt>Address check</dt>
              <dd role="status">
                {check.status === "checking" ? <Chip tone="muted" busy>Checking</Chip> : check.status === "ready" ? <Chip tone="ok">It can receive this prize</Chip> : check.status === "blocked" ? <Chip tone="bad">{check.detail}</Chip> : <Chip tone="warn">{check.detail}</Chip>}
              </dd>
            </div>
          </dl>
          <p>{demo ? "The demo organizer signs this change." : "Your wallet signs this change and pays a small network fee."} Nobody is paid by it. Their claim link stops working at once.</p>
          <p className="muted small">Got more than one reply from this winner? Approve only the newest.</p>
          {error ? <Notice tone="bad" title="Not changed">{error}</Notice> : null}
          <div className="row">
            <button type="button" className="btn primary" disabled={busy !== null || check.status !== "ready" || notOrganizer} onClick={() => void approve()}>
              {busy ? "Changing…" : demo || wallet.address ? "Approve this address" : "Connect wallet and approve"}
            </button>
            {notOrganizer ? <span className="caution">The connected wallet didn't create this run.</span> : check.status === "blocked" ? <span className="caution">This address can't be used. Ask the winner for another.</span> : check.status === "error" ? <button type="button" className="btn" onClick={() => setAsked((n) => n + 1)}>Check again</button> : null}
          </div>
        </div>
      </section>
    </div>
  );
}

export default function ReplyPage() {
  useTitle(TITLE);
  const { runId, entryIndex } = useParams();
  const { hash } = useLocation();
  // Read once: the page keeps its answer when the run is read again.
  const [reply] = useState(() => parseReply(hash));
  const index = parseEntryIndexParam(entryIndex);
  if (index === null || !reply) return <Refused title="This reply link can't be read">{UNREADABLE}</Refused>;
  return (
    <div className="stack">
      <BackLink to={`/run/${runId}/check`}>Check addresses</BackLink>
      <RunGate param={runId} skeleton={<PageSkeleton title={TITLE} />}>{(run, reload) => <ReplyView run={run} index={index} reply={reply} reload={reload} />}</RunGate>
    </div>
  );
}
