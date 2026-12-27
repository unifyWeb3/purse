import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Tone } from "../lib/entryView";
import { contractExplorerUrl, txExplorerUrl } from "../lib/explorer";
import { shortAddress } from "../lib/format";

export function Chip({ tone, busy, children }: { tone: Tone; busy?: boolean; children: ReactNode }) {
  return <span className={`chip ${tone}${busy ? " busy" : ""}`}>{children}</span>;
}

export function Notice({ tone, title, children, action }: { tone: "ok" | "warn" | "bad" | "accent"; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : undefined}>
      <div className="row between start">
        <div>
          {title ? <strong>{title}</strong> : null}
          {children ? <div className={title ? "muted" : undefined}>{children}</div> : null}
        </div>
        {action}
      </div>
    </div>
  );
}

export function Skeleton({ width = "100%", height = 16 }: { width?: number | string; height?: number }) {
  return <div className="skel" style={{ width, height }} aria-hidden="true" />;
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
    <a className="mono" href={url} target="_blank" rel="noreferrer noopener" title={id}>
      {text}
    </a>
  ) : (
    <span className="mono">{text}</span>
  );
}

export function CopyButton({ text, label = "Copy link", small = true }: { text: string | (() => string); label?: string; small?: boolean }) {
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
    <span className="row" style={{ gap: 8 }}>
      <button type="button" className={`btn${small ? " small" : ""}`} onClick={copy}>
        {label}
      </button>
      <span aria-live="polite" className={state === "copied" ? "copy-ok" : "err"}>
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </span>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="muted back">
      ← {children}
    </Link>
  );
}

/** The page's title in the browser tab, history and screen readers. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Purse`;
  }, [title]);
}
