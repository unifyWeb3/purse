import type { ReactNode } from "react";
import { PageHead } from "./PageHead";
import { BackLink, RunSteps, Skeleton } from "./ui";

/**
 * What a page looks like before its data arrives: the same outer shapes as the loaded page, so
 * nothing moves when it is replaced. Text that never changes is the real text; only what comes
 * from the network is a grey bar. Each is one status for a screen reader and no more.
 */

/** A line of text: the bar sits in a box as tall as the line it stands for. */
function Line({ width = "100%", height = 24, bar = 14 }: { width?: number | string; height?: number; bar?: number }) {
  return (
    <span className="skel-line" style={{ height }}>
      <Skeleton width={width} height={bar} />
    </span>
  );
}

/** A page of the app before its data arrives: the head it will have, and one card of rows. */
export function PageSkeleton({ title }: { title: string }) {
  return (
    <Shell label={`Loading ${title}`}>
      <PageHead title={title} line={<Line width="50%" />} />
      <section className="panel" aria-hidden="true">
        <div className="panel-body"><TableRows rows={4} /></div>
      </section>
    </Shell>
  );
}

function Shell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="stack-lg" role="status" aria-label={label}>
      {children}
    </div>
  );
}

function TableRows({ rows, tall }: { rows: number; tall?: boolean }) {
  return (
    <div className={tall ? "skel-table tall" : "skel-table"} aria-hidden="true">
      <div className="skel-head"><Skeleton width="40%" height={12} /></div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row">
          <Skeleton width="55%" height={16} />
          <Skeleton width={72} height={16} />
          <Skeleton width="30%" height={16} className="wide-only" />
        </div>
      ))}
      {tall ? <div className="skel-foot"><Skeleton width={90} height={20} /><Skeleton width={120} height={20} /></div> : null}
    </div>
  );
}

/** The slip: ribbon, name, seal, the winners, the three buttons under it. */
export function ReceiptSkeleton() {
  return (
    <Shell label="Loading the receipt">
      <section className="slip stack">
        <div className="slip-head" aria-hidden="true">
          <div style={{ flex: 1 }}>
            <Line width="45%" />
            <div className="skel-line" style={{ height: 34 }}><Skeleton width="60%" height={24} /></div>
            <Line width="60%" />
            <div className="receipt-total">
              <div className="skel-line" style={{ height: 20 }}><Skeleton width={80} height={12} /></div>
              <div className="skel-line" style={{ height: 44 }}><Skeleton width={190} height={34} /></div>
              <div className="skel-line" style={{ height: 28 }}><Skeleton width={150} height={16} /></div>
            </div>
            <div className="skel-line" style={{ height: 24, marginTop: 8 }}><Skeleton width={140} height={14} /></div>
          </div>
          <div className="skel seal" style={{ width: 120, height: 120, borderRadius: "50%" }} />
        </div>
        <div className="skel-figures" aria-hidden="true">
          <Skeleton height={57} />
          <Skeleton height={57} />
        </div>
        <div className="skel-phone-pad" aria-hidden="true" />
        <TableRows rows={4} tall />
        <Line width="80%" />
        <Line width="55%" />
        <h1 className="sr-only">Loading the receipt</h1>
      </section>
      <div className="row" aria-hidden="true">
        <Skeleton width={190} height={44} />
        <Skeleton width={150} height={44} />
        <Skeleton width={90} height={44} />
      </div>
    </Shell>
  );
}

/** The address check: the head, the steps, the result, the winners. */
export function AddressSkeleton() {
  return (
    <Shell label="Loading the addresses">
      <PageHead title="Check addresses" line={<Line width="70%" />} />
      <RunSteps current={2} />
      <section className="panel" aria-hidden="true">
        <div className="panel-body row between">
          <Line width="45%" />
        </div>
      </section>
      <section className="panel" aria-hidden="true">
        <div className="panel-head"><Skeleton width={110} height={22} /></div>
        <div className="panel-body"><TableRows rows={5} /></div>
      </section>
    </Shell>
  );
}

/** The payment: way back, the head, the steps, who gets paid and, beside them, what leaves the wallet. */
export function PaySkeleton() {
  return (
    <Shell label="Loading the payment">
      <BackLink to="/app">Home</BackLink>
      <PageHead title="Pay winners" line={<Line width="40%" />} />
      <RunSteps current={3} />
      <div className="pay-grid" aria-hidden="true">
        <section className="panel pay-main">
          <div className="panel-head"><Skeleton width={120} height={22} /></div>
          <div className="panel-body"><TableRows rows={3} /></div>
        </section>
        <aside className="pay-aside">
          <div className="panel">
            <div className="panel-body stack">
              <Skeleton width={90} height={14} />
              <Skeleton width={180} height={44} />
              <Skeleton height={120} />
              <Skeleton height={44} />
            </div>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
