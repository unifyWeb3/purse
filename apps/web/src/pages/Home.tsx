import { useState } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import type { Lock } from "@purse/client/clasp";
import { HomeTable, type HomeRow } from "../components/home/HomeTable";
import { LivePrices } from "../components/Oracle";
import { PageHead, type How } from "../components/PageHead";
import { Skeleton, useTitle } from "../components/ui";
import { useRate } from "../hooks/data";
import { clasp } from "../hooks/useLock";
import { useReads } from "../hooks/useReads";
import { getPurseClient } from "../lib/client";
import { runName, runStatus } from "../lib/entryView";
import { formatUsdCents, pluralize } from "../lib/format";
import { lockStatus, prizeSums } from "../lib/homeTotals";
import { localLocks } from "../lib/localLocks";
import { paymentState } from "../lib/rounds";
import { localRunIds } from "../lib/txstore";

const HOW: How = {
  steps: [
    { title: "List or lock", text: "List the winners with their prizes in dollars. Or lock the money before the judging." },
    { title: "Pay or judge", text: "You pay a saved list from your wallet. A lock pays only the winners its judges chose." },
    { title: "Claim", text: "A winner with a wallet is paid at once. A winner without one gets a link and claims the prize." },
    { title: "Check the receipt", text: "Each payment leaves a public receipt with the rate it used. Anyone can open it." },
  ],
  note: "Only this browser remembers what you made here. Anyone can open a run by its number.",
};

const readRun = (id: string) => getPurseClient().getRun(BigInt(id));
const readLock = (id: string) => clasp.getLock(BigInt(id));

export default function HomePage() {
  useTitle("Home");
  const [runIds] = useState(localRunIds);
  const [locks] = useState(localLocks);
  return (
    <div className="stack-lg">
      <PageHead title="Home" line="The prizes you made in this browser, and what they wait for." how={HOW} />
      {runIds.length === 0 && locks.length === 0 ? <FirstVisit /> : <Standing runIds={runIds} lockIds={locks.map((l) => l.id)} />}
    </div>
  );
}

function FirstVisit() {
  return (
    <div className="home-tiles">
      <section className="panel home-tile" aria-labelledby="judge-h">
        <h2 id="judge-h">Judge a practice contest</h2>
        <p>Give three made-up projects a score. It is sealed on your device, a contract adds it to two others without opening any, and pays the winners in test money. About a minute, no wallet.</p>
        <Link to="/lock" className="btn primary">Take a seat</Link>
      </section>
      <section className="panel home-tile" aria-labelledby="demo-h">
        <h2 id="demo-h">Pay a list of winners</h2>
        <p>Pay $100.00 to three winners from our demo wallet. A fourth has an exchange address and isn't paid. No wallet.</p>
        <Link to="/demo" className="btn">Start the demo</Link>
      </section>
    </div>
  );
}

function Standing({ runIds, lockIds }: { runIds: string[]; lockIds: string[] }) {
  const runs = useReads<Run>(runIds, readRun);
  const locks = useReads<Lock>(lockIds, readLock);
  const rate = useRate();
  const [now] = useState(() => Math.floor(Date.now() / 1000));

  const runRows = runIds.map((id): HomeRow => {
    const run = runs.got[id];
    if (!run) return { id, to: `/r/${id}`, name: `Run ${id}` };
    if (run === "unread") return { id, to: `/r/${id}`, name: `Run ${id}`, total: "unavailable", status: { tone: "warn", label: "Couldn't be read" } };
    const open = paymentState(run) !== "full";
    return { id, to: open ? `/run/${id}/check` : `/r/${id}`, name: runName(run), total: formatUsdCents(run.totalUsdCents), status: runStatus(run), at: run.createdAt };
  });
  const lockRows = lockIds.map((id): HomeRow => {
    const lock = locks.got[id];
    const to = `/lock/${id}`;
    if (!lock) return { id, to, name: `Lock ${id}` };
    if (lock === "unread") return { id, to, name: `Lock ${id}`, total: "unavailable", status: { tone: "warn", label: "Couldn't be read" } };
    return { id, to, name: lock.name, total: formatUsdCents(lock.promisedCents), status: lockStatus(lock, now), at: lock.lockedAt };
  });

  return (
    <>
      <div className="home-top">
        <Prizes runIds={runIds} got={runs.got} again={runs.again} locks={lockRows.length > 0} />
        <section className="panel home-rate" aria-labelledby="rate-h">
          <div className="panel-head"><h2 id="rate-h">XLM right now</h2></div>
          <div className="panel-body"><LivePrices load={rate.load} reading={rate.reading} onRefresh={rate.refresh} /></div>
        </section>
      </div>
      {runRows.length > 0 ? <HomeTable title="Your runs" what="Run" dated="Saved" rows={runRows} /> : null}
      {lockRows.length > 0 ? (
        <HomeTable
          title="Your locks"
          note={lockIds.some((id) => locks.got[id] === "unread") ? <>Not every lock could be read. <button type="button" className="btn link" onClick={locks.again}>Read again</button></> : null}
          what="Lock"
          dated="Locked"
          rows={lockRows}
        />
      ) : null}
    </>
  );
}

function Prizes({ runIds, got, again, locks }: { runIds: string[]; got: Record<string, Run | "unread">; again: () => void; /** There are locks further down, so "nothing here" would be wrong. */ locks: boolean }) {
  const reading = runIds.some((id) => !got[id]);
  const read = runIds.map((id) => got[id]).filter((r): r is Run => !!r && r !== "unread");
  const unread = runIds.filter((id) => got[id] === "unread").length;
  const sums = prizeSums(read);
  const figure = (cents: bigint) => (reading ? <Skeleton width={96} height={34} /> : read.length === 0 ? <span className="muted small">unavailable</span> : formatUsdCents(cents));
  return (
    <section className="panel home-prizes" aria-labelledby="prizes-h">
      <div className="panel-head">
        <h2 id="prizes-h">Your prizes</h2>
        <p className="muted small">{runIds.length > 0 ? "From the runs saved in this browser." : locks ? <>Nothing paid from a list yet. <Link to="/demo">Try it with our demo wallet</Link>.</> : "No runs are saved in this browser yet."}</p>
      </div>
      <div className="panel-body stack-lg">
        {runIds.length > 0 ? (
          <div className="stack" aria-busy={reading}>
            <dl className="home-sums">
              <div><dt>Paid</dt><dd>{figure(sums.paid)}</dd></div>
              <div><dt>Waiting to be claimed</dt><dd>{figure(sums.waiting)}</dd></div>
              <div><dt>Not paid yet</dt><dd>{figure(sums.unpaid)}</dd></div>
            </dl>
            {!reading && unread > 0 ? (
              <p className="caution">
                {pluralize(unread, "run")} couldn't be read{read.length > 0 ? `, so these sums leave ${unread === 1 ? "it" : "them"} out` : ""}. <button type="button" className="btn link" onClick={again}>Read again</button>
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="row">
          <Link to="/new" className="btn primary">Pay winners</Link>
          <Link to="/lock" className="btn">Lock prizes</Link>
          <Link to="/receive" className="btn">Receive</Link>
        </div>
      </div>
    </section>
  );
}
