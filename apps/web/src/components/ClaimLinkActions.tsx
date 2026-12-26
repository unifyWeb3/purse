import { useNavigate } from "react-router-dom";
import type { Entry } from "@purse/client";
import { claimLinkFor } from "../lib/claimLinks";
import { CopyButton } from "./ui";

/**
 * The winner's side of a held prize. The link is a bearer secret kept in this
 * tab's memory, so it is opened by a click handler and never written to the page.
 */
export function ClaimLinkActions({ runId, entry }: { runId: bigint; entry: Entry }) {
  const navigate = useNavigate();
  const link = claimLinkFor(runId, entry);
  if (!link) return <span className="muted small">Only the winner's claim link opens this prize.</span>;
  return (
    <span className="row">
      <button
        type="button"
        className="btn small"
        onClick={() => {
          const url = new URL(link);
          navigate(url.pathname + url.hash);
        }}
      >
        Claim as {entry.label}
      </button>
      <CopyButton text={link} label="Copy claim link" />
    </span>
  );
}
