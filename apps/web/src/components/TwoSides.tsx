import { useRef, useState, type KeyboardEvent } from "react";
import type { Entry, Run } from "@purse/client";
import type { Load } from "../hooks/data";
import { destinationText, nameClass, runName, runStatus } from "../lib/entryView";
import { formatRate, formatUsdCents, formatUtcDeadline, formatXlm, pluralize } from "../lib/format";
import { sharedFigures, sidesFacts, winnerChip, winnerSentence, type SidesFacts } from "../lib/twoSides";
import { useReveal } from "./Reveal";
import { Seal } from "./Seal";
import { Chip, Skeleton } from "./ui";

type Side = "organizer" | "winner";
const SIDES: { id: Side; label: string }[] = [
  { id: "organizer", label: "Organizer" },
  { id: "winner", label: "Winner" },
];

const where = (e: Entry) => (e.destination.kind === "claim" ? `claim link, until ${formatUtcDeadline(e.deadline)}` : destinationText(e));

/** What the organizer typed, what the contract read, and what left the wallet, for one real payment. */
function OrganizerSide({ run, facts }: { run: Run; facts: SidesFacts }) {
  const fig = sharedFigures(facts);
  const status = runStatus(run);
  const { proof } = facts;
  return (
    <div className="side stack">
      <h3 className="h3">What the organizer did</h3>
      <div className="side-cols">
      <div>
        <p className="small muted">Typed</p>
        <ul className="plain-list side-list">
          {run.entries.slice(0, 4).map((e) => (
            <li key={e.index} className={e.index === facts.entry.index ? "mine" : undefined}>
              <span>{e.label}</span>
              <strong className="num">{formatUsdCents(e.usdCents)}</strong>
              <span className="small muted">{where(e)}</span>
            </li>
          ))}
        </ul>
        {run.entries.length > 4 ? <p className="small muted">and {run.entries.length - 4} more</p> : null}
      </div>
      <div className="stack">
      <div>
        <p className="small muted">Read by the contract while paying, {fig.date}</p>
        <dl className="midpoint num">
          <div><dt>Reflector</dt><dd>${formatRate(proof.reflectorPrice)}</dd></div>
          <div className="mid"><dt>Midpoint</dt><dd>{fig.rate}</dd></div>
          <div><dt>RedStone</dt><dd>${formatRate(proof.redstonePrice)}</dd></div>
        </dl>
      </div>
      <div>
        <p className="small muted">Left the wallet</p>
        <p className="num"><strong>{formatXlm(facts.paidStroops)} XLM</strong> for {pluralize(facts.winners, "winner")}</p>
        <p className="small muted num">{facts.entry.label}: {fig.usd} is {fig.xlm}</p>
      </div>
      <Chip tone={status.tone}>{status.label}</Chip>
      </div>
      </div>
    </div>
  );
}

/** The same prize as the winner reads it. */
function WinnerSide({ run, facts }: { run: Run; facts: SidesFacts }) {
  const fig = sharedFigures(facts);
  const { entry } = facts;
  const chip = winnerChip(entry);
  return (
    <div className="side slip stack">
      <div className="slip-head">
        <div>
          <p className="muted">A prize from</p>
          <p className={`slip-name${nameClass(run.name)}`}>{runName(run)}</p>
          <p className="muted">For {entry.label}</p>
        </div>
        <Seal run={run} size={104} line={0.4} />
      </div>
      <p className="claim-amount num">{fig.usd}</p>
      <p className="muted num">{fig.xlm}, at {fig.rate} each on {fig.date}. Test money, worth nothing outside Stellar testnet.</p>
      <Chip tone={chip.tone}><strong>{chip.label}</strong></Chip>
      <p>{winnerSentence(entry, Math.floor(Date.now() / 1000))}</p>
    </div>
  );
}

/** One prize, shown from both sides, from the example run's real data. Left out when there is nothing real to show. */
export function TwoSides({ load }: { load: Load<Run | null> }) {
  const [side, setSide] = useState<Side>("winner");
  const tabs = useRef<Record<Side, HTMLButtonElement | null>>({ organizer: null, winner: null });
  const reveal = useReveal<HTMLElement>();
  if (load.state === "error" || load.state === "undeployed") return null;
  const run = load.state === "ready" ? load.data : null;
  const facts = run ? sidesFacts(run) : null;
  if (load.state === "ready" && !facts) return null;

  function key(e: KeyboardEvent, at: number) {
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? (at + 1) % 2 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (at + 1) % 2 : e.key === "Home" ? 0 : e.key === "End" ? 1 : null;
    if (to === null) return;
    e.preventDefault();
    setSide(SIDES[to].id);
    tabs.current[SIDES[to].id]?.focus();
  }

  return (
    <section aria-labelledby="sides-h" className="sides reveal" ref={reveal}>
      <div className="stack">
        <h2 id="sides-h" className="h1">One prize, seen from both sides</h2>
        <p className="lead">The same real payment on testnet, as the organizer made it and as the winner reads it. Every figure is the same on both.</p>
      </div>
      <div className="sides-switch" role="tablist" aria-label="Whose side">
        {SIDES.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => { tabs.current[s.id] = el; }}
            type="button"
            role="tab"
            id={`side-tab-${s.id}`}
            aria-selected={side === s.id}
            aria-controls={`side-${s.id}`}
            tabIndex={side === s.id ? 0 : -1}
            className="sides-tab"
            onClick={() => setSide(s.id)}
            onKeyDown={(e) => key(e, i)}
          >
            {s.label}
          </button>
        ))}
      </div>
      {/* Both sides sit in one cell, so the taller one sets the height and nothing jumps when they change. */}
      <div className="sides-stage">
        {run && facts ? (
          <>
            {SIDES.map((s) => (
              <div key={s.id} id={`side-${s.id}`} role="tabpanel" aria-labelledby={`side-tab-${s.id}`} className="sides-panel" data-on={side === s.id} inert={side !== s.id}>
                {s.id === "organizer" ? <OrganizerSide run={run} facts={facts} /> : <WinnerSide run={run} facts={facts} />}
              </div>
            ))}
          </>
        ) : (
          <div className="sides-panel" data-on="true" role="status" aria-label="Reading a real payment from testnet">
            <div className="side stack">
              <Skeleton width="50%" height={24} />
              <Skeleton height={20} />
              <Skeleton height={20} />
              <Skeleton width="70%" height={20} />
              <Skeleton height={96} />
              <Skeleton width="40%" height={24} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
