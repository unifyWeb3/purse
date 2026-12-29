import { Link, useNavigate } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { claimLinkFor } from "../lib/claimLinks";
import { isDemoRun } from "../lib/demoRuns";
import { localRunIds } from "../lib/txstore";
import { CopyButton } from "./ui";

/** Claim links are never stored, so a reload forgets the demo's too. A new demo makes a new one. Only for who ran the demo. */
export function LostDemoLink() {
  return <span className="small">This tab no longer has the claim link: Purse never stores them. <Link to="/demo">Start a new demo</Link> to claim as the winner.</span>;
}

/**
 * What the organizer can do with a prize that waits for its winner: copy the link and send it.
 * In the demo a visitor can also step into the winner's shoes. The link is a bearer secret kept
 * in this tab's memory, so it is opened by a click handler and never written to the page.
 */
export function ClaimLinkActions({ run, entry, primary }: { run: Run; entry: Entry; primary?: "claim" | "copy" }) {
  const navigate = useNavigate();
  const link = claimLinkFor(run.id, entry);
  if (!link) return isDemoRun(run) && localRunIds().includes(run.id.toString()) ? <LostDemoLink /> : <span className="muted small">Only the winner's claim link opens this prize.</span>;
  return (
    <span className="row">
      {isDemoRun(run) ? (
        <button
          type="button"
          className={primary === "claim" ? "btn primary" : "btn"}
          onClick={() => {
            const url = new URL(link);
            navigate(url.pathname + url.hash);
          }}
        >
          Claim as {entry.label}
        </button>
      ) : null}
      <CopyButton text={link} label="Copy claim link" primary={primary === "copy"} />
    </span>
  );
}
