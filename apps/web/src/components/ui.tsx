import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Entry } from "@purse/client";
import { destinationSummary } from "../lib/address";
import { isMemoRequiredAddress } from "../lib/blocklist";
import { destinationText, type Tone } from "../lib/entryView";
import { accountExplorerUrl, contractExplorerUrl, txExplorerUrl } from "../lib/explorer";
import { shortAddress } from "../lib/format";

/** One shape per tone, so a status reads without its colour. */
const MARKS: Record<Tone, ReactNode> = {
  ok: <><circle cx="8" cy="8" r="8" fill="var(--ok)" /><path d="M4.5 8.2 7 10.7l4.5-5" fill="none" stroke="#fff" strokeWidth="1.8" /></>,
  accent: <><circle cx="8" cy="8" r="7.25" fill="#fff" stroke="var(--ink)" strokeWidth="1.5" /><path d="M8 .75a7.25 7.25 0 0 1 0 14.5z" fill="var(--prize)" stroke="var(--ink)" strokeWidth="1.5" /></>,
  warn: <><path d="M8 1 15.5 14.5H.5z" fill="var(--warn)" /><path d="M8 6v4M8 11.6v1.4" stroke="#fff" strokeWidth="1.6" /></>,
  bad: <><rect width="16" height="16" rx="3" fill="var(--bad)" /><path d="m4.8 4.8 6.4 6.4M11.2 4.8l-6.4 6.4" stroke="#fff" strokeWidth="1.8" /></>,
  muted: <circle cx="8" cy="8" r="7" fill="none" stroke="var(--field)" strokeWidth="1.5" />,
};

function Mark({ tone, busy }: { tone: Tone; busy?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      {busy ? <circle cx="8" cy="8" r="7" fill="none" stroke="var(--field)" strokeWidth="1.5" strokeDasharray="30 14" /> : MARKS[tone]}
    </svg>
  );
}

export function Chip({ tone, busy, children }: { tone: Tone; busy?: boolean; children: ReactNode }) {
  return <span className={`chip ${tone}${busy ? " busy" : ""}`}><Mark tone={tone} busy={busy} /><span>{children}</span></span>;
}

export function Notice({ tone, title, children, action }: { tone: "ok" | "warn" | "bad" | "accent"; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : undefined}>
      {tone === "accent" ? null : <Mark tone={tone} />}
      <div className="row between start">
        <div>
          {title ? <strong>{title}</strong> : null}
          {children ? <div>{children}</div> : null}
        </div>
        {action}
      </div>
    </div>
  );
}

export function Skeleton({ width = "100%", height = 16, className }: { width?: number | string; height?: number; className?: string }) {
  return <span className={className ? `skel block ${className}` : "skel block"} style={{ width, height }} aria-hidden="true" />;
}

/**
 * A figure that is an estimate and can change under the reader's eyes: the new one rises 3 px and
 * fades in. Never for a number the contract recorded, which doesn't change.
 */
export function Settle({ value, children }: { value: string; children: ReactNode }) {
  const [seen, setSeen] = useState(value);
  const [changes, setChanges] = useState(0);
  if (seen !== value) {
    setSeen(value);
    setChanges(changes + 1);
  }
  return <span key={changes} className={changes > 0 ? "settle" : undefined}>{children}</span>;
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="stack" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={20} />
      ))}
    </div>
  );
}

export function TxLink({ hash, label = "view ↗", looking = false }: { hash: string | null | undefined; label?: string; looking?: boolean }) {
  const url = txExplorerUrl(hash);
  if (!url) return <span className="muted">{looking ? "looking up…" : "unavailable"}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" title={hash ?? undefined} className="nowrap">
      {label}
    </a>
  );
}

export function ContractLink({ id, label }: { id: string | null | undefined; label?: string }) {
  const url = contractExplorerUrl(id);
  if (!id) return <span className="muted">unavailable</span>;
  const text = label ?? shortAddress(id, 5, 4);
  return url ? (
    <a className="mono nowrap" href={url} target="_blank" rel="noreferrer noopener" title={id}>
      {text}
    </a>
  ) : (
    <span className="mono">{text}</span>
  );
}

export function AccountLink({ address }: { address: string }) {
  const url = accountExplorerUrl(address);
  return url ? <a className="mono nowrap" href={url} target="_blank" rel="noreferrer noopener" title={address}>{shortAddress(address)}</a> : <span className="mono">{shortAddress(address)}</span>;
}

export function CopyButton({ text, label = "Copy link", primary = false }: { text: string | (() => string); label?: string; primary?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2500);
  }
  return (
    <span className="copy">
      <button type="button" className={primary ? "btn primary" : "btn"} onClick={copy}>
        {label}
      </button>
      <span aria-live="polite" className={state === "copied" ? "copy-ok" : "err"}>
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </span>
  );
}

/** Nothing to show yet: what will be here, and the one thing to do. */
export function Empty({ children }: { children: ReactNode }) {
  return <div className="panel"><div className="panel-body stack muted">{children}</div></div>;
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="back">
      ← {children}
    </Link>
  );
}

/** Where a prize goes, short enough for a table. */
export function DestinationText({ entry }: { entry: Pick<Entry, "destination"> }) {
  if (entry.destination.kind === "claim") return <span>claim link</span>;
  const listed = isMemoRequiredAddress(entry.destination.address);
  return <span>{listed ? "exchange address " : ""}<span className="mono nowrap" title={destinationSummary(entry.destination)}>{destinationText(entry)}</span></span>;
}

/** The page's title in the browser tab, history and screen readers. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Purse`;
  }, [title]);
}

/** The same for a state inside a page, such as "not found". */
export function TabTitle({ title }: { title: string }) {
  useTitle(title);
  return null;
}

const RUN_STEPS = ["List winners", "Check addresses", "Pay", "Share the receipt"];

/** Where the organizer is in the one job the pages share. `current` counts from 1. */
export function RunSteps({ current }: { current: number }) {
  return (
    <ol className="run-steps" aria-label="Steps of a payout run">
      {RUN_STEPS.map((name, i) => {
        const at = i + 1 < current ? "done" : i + 1 === current ? "now" : "next";
        return (
          <li key={name} className={at} aria-current={at === "now" ? "step" : undefined}>
            <span className="n" aria-hidden="true">{at === "done" ? "✓" : i + 1}</span>
            <span>{name}{at === "done" ? <span className="sr-only"> (done)</span> : null}</span>
          </li>
        );
      })}
    </ol>
  );
}
