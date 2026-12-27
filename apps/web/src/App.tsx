import { Component, lazy, Suspense, type ReactNode } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { SkeletonRows, useTitle } from "./components/ui";
import Landing from "./pages/Landing";

const ReceiptPage = lazy(() => import("./pages/Receipt"));
const ClaimPage = lazy(() => import("./pages/Claim"));
// The organizer's three pages load together. New claim links exist only in this tab, so
// nothing may still have to be downloaded between saving a run and paying it.
const organizer = () => import("./pages/organizer");
const NewRunPage = lazy(() => organizer().then((m) => ({ default: m.NewRunPage })));
const CheckPage = lazy(() => organizer().then((m) => ({ default: m.CheckPage })));
const PayPage = lazy(() => organizer().then((m) => ({ default: m.PayPage })));

function NotFound() {
  useTitle("Page not found");
  return (
    <div className="stack">
      <h1 className="big">Page not found</h1>
      <p className="muted">Start from the <Link to="/">front page</Link>.</p>
    </div>
  );
}

/** A page whose code didn't arrive, or that broke while drawing, says so instead of going blank. */
class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="stack">
        <h1 className="big">This page didn't load</h1>
        <p>What is on the network is unchanged. Check your connection, then load the page again.</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>Load again</button>
      </div>
    );
  }
}

const page = (node: ReactNode) => (
  <PageBoundary>
    <Suspense fallback={<SkeletonRows rows={5} />}>{node}</Suspense>
  </PageBoundary>
);

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={page(<Landing />)} />
        <Route path="/new" element={page(<NewRunPage />)} />
        <Route path="/r/:runId" element={page(<ReceiptPage />)} />
        <Route path="/run/:runId/check" element={page(<CheckPage />)} />
        <Route path="/run/:runId/pay" element={page(<PayPage />)} />
        <Route path="/c/:runId/:entryIndex" element={page(<ClaimPage />)} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
