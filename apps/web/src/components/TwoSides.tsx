import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import type { Load } from "../hooks/data";
import { destinationText, nameClass, runName, runStatus } from "../lib/entryView";
import { formatRate, formatUtcDeadline, formatXlm, pluralize } from "../lib/format";
import { sharedFigures, sidesFacts, winnerChip, winnerSentence, type SidesFacts } from "../lib/twoSides";
import { ClaimPurse } from "./Purse";
import { useReveal } from "./Reveal";
import { Seal } from "./Seal";
import { Chip, Skeleton } from "./ui";

type Side = "organizer" | "winner";
const SIDES: { id: Side; label: string }[] = [
  { id: "organizer", label: "Organizer" },
  { id: "winner", label: "Winner" },
];
const DOES: Record<Side, string> = {
  organizer: "You sign once, and everyone on the list is paid.",
  winner: "You open a link, and the prize is yours to claim.",
};

const where = (e: Entry) => (e.destination.kind === "claim" ? `claim link, until ${formatUtcDeadline(e.deadline)}` : destinationText(e));

/** The parts of the slip that change with the side. Both are drawn, one above the other, and only one is shown. */
function Part({ on, children }: { on: boolean; children: ReactNode }) {
  return <div className="sides-part" data-on={on} inert={!on}>{children}</div>;
}

function OrganizerTop({ facts }: { facts: SidesFacts }) {
  return (
    <div>
      <p className="muted">You pay</p>
      <p className="slip-name">{facts.entry.label}</p>
      <p className="small muted">{where(facts.entry)}</p>
    </div>
  );
}
function WinnerTop({ run, facts }: { run: Run; facts: SidesFacts }) {
  return (
    <div>
      <p className="muted">A prize from</p>
      <p className={`slip-name${nameClass(run.name)}`}>{runName(run)}</p>
      <p className="small muted">For {facts.entry.label}</p>
    </div>
  );
}
function OrganizerBottom({ run, facts }: { run: Run; facts: SidesFacts }) {
  const status = runStatus(run);
  const { proof } = facts;
  return (
    <div className="stack">
      <dl className="midpoint num">
        <div><dt>Reflector</dt><dd>${formatRate(proof.reflectorPrice)}</dd></div>
        <div className="mid"><dt>Midpoint</dt><dd>${formatRate(proof.medianPrice)}</dd></div>
        <div><dt>RedStone</dt><dd>${formatRate(proof.redstonePrice)}</dd></div>
      </dl>
      <p className="num">Left your wallet: <strong>{formatXlm(facts.paidStroops)} XLM</strong> for {pluralize(facts.winners, "winner")}</p>
      <div className="row between">
        <Chip tone={status.tone}>{status.label}</Chip>
        <Link to={`/r/${run.id.toString()}`} className="small">Receipt {run.id.toString()}</Link>
      </div>
    </div>
  );
}
function WinnerBottom({ run, facts }: { run: Run; facts: SidesFacts }) {
  const { entry } = facts;
  const chip = winnerChip(entry);
  const arrived = entry.status === "claimed" || entry.status === "paid";
  return (
    <div className="stack">
      <div className="side-next">
        <ClaimPurse open={arrived} />
        <div className="stack">
          <Chip tone={chip.tone}><strong>{chip.label}</strong></Chip>
          <p>{winnerSentence(entry, Math.floor(Date.now() / 1000))}</p>
        </div>
      </div>
      <div className="row between">
        <Seal run={run} size={64} line={0.35} />
        <span className="small muted num">{sharedFigures(facts).date}</span>
      </div>
    </div>
  );
}

/**
 * One prize, shown from both sides. The middle of the slip (dollars, XLM, rate) is one piece that
 * never moves: the figures stay still while the side flips above and below them.
 */
export function TwoSides({ load }: { load: Load<Run | null> }) {
  const [side, setSide] = useState<Side>("winner");
  const tabs = useRef<Record<Side, HTMLButtonElement | null>>({ organizer: null, winner: null });
  const reveal = useReveal<HTMLElement>();
  if (load.state === "error" || load.state === "undeployed") return null;
  const run = load.state === "ready" ? load.data : null;
  const facts = run ? sidesFacts(run) : null;
  if (load.state === "ready" && !facts) return null;

  function key(e: KeyboardEvent, at: number) {
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp" ? (at + 1) % 2 : e.key === "Home" ? 0 : e.key === "End" ? 1 : null;
    if (to === null) return;
    e.preventDefault();
    setSide(SIDES[to].id);
    tabs.current[SIDES[to].id]?.focus();
  }

  const fig = facts ? sharedFigures(facts) : null;
  return (
    <section aria-labelledby="sides-h" className="sides reveal" ref={reveal}>
      <div className="sides-grid">
        <div className="sides-text stack">
          <h2 id="sides-h" className="h1">One prize, seen from both sides</h2>
          <p className="lead">The same real payment on testnet. The figures never change; only who is looking does.</p>
          <div className="sides-switch" role="tablist" aria-label="Whose side" data-side={side}>
            <span className="sides-thumb" aria-hidden="true" />
            {SIDES.map((s, i) => (
              <button
                key={s.id}
                ref={(el) => { tabs.current[s.id] = el; }}
                type="button"
                role="tab"
                id={`side-tab-${s.id}`}
                aria-selected={side === s.id}
                aria-controls="side-slip"
                tabIndex={side === s.id ? 0 : -1}
                className="sides-tab"
                onClick={() => setSide(s.id)}
                onKeyDown={(e) => key(e, i)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="sides-does">
            {SIDES.map((s) => <p key={s.id} className="sides-part" data-on={side === s.id} aria-hidden={side !== s.id}>{DOES[s.id]}</p>)}
          </div>
        </div>

        <div id="side-slip" role="tabpanel" aria-labelledby={`side-tab-${side}`} className="slip sides-slip">
          {run && facts && fig ? (
            <>
              <div className="sides-stage">
                <Part on={side === "organizer"}><OrganizerTop facts={facts} /></Part>
                <Part on={side === "winner"}><WinnerTop run={run} facts={facts} /></Part>
              </div>
              {/* The same on both sides, and drawn once. */}
              <div className="sides-core">
                <p className="claim-amount num">{fig.usd}</p>
                <p className="num"><strong>{fig.xlm}</strong></p>
                <p className="small muted num">at {fig.rate} each, {fig.date}</p>
              </div>
              <div className="sides-stage">
                <Part on={side === "organizer"}><OrganizerBottom run={run} facts={facts} /></Part>
                <Part on={side === "winner"}><WinnerBottom run={run} facts={facts} /></Part>
              </div>
            </>
          ) : (
            <div className="stack" role="status" aria-label="Reading a real payment from testnet">
              <Skeleton width="40%" height={24} />
              <Skeleton width="55%" height={56} />
              <Skeleton width="45%" height={20} />
              <Skeleton height={150} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
