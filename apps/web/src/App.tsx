import { Link, Route, Routes } from "react-router-dom";
import { AppShell, DocumentLayout, SiteLayout } from "./components/Layout";
import { useTitle } from "./components/ui";
import AddressPage from "./pages/Address";
import CheckPage from "./pages/Check";
import ClaimPage from "./pages/Claim";
import DemoPage from "./pages/Demo";
import FundPage from "./pages/Fund";
import HomePage from "./pages/Home";
import JudgeCodePage from "./pages/JudgeCode";
import Landing from "./pages/Landing";
import LockPage from "./pages/Lock";
import LockIntroPage from "./pages/LockIntro";
import LockNewPage from "./pages/LockNew";
import NewRunPage from "./pages/NewRun";
import PayPage from "./pages/Pay";
import ProofPage from "./pages/Proof";
import RatePage from "./pages/Rate";
import ReceiptPage from "./pages/Receipt";
import ReceivePage from "./pages/Receive";
import ReplyPage from "./pages/Reply";

// All pages ship together on purpose. Splitting them was measured on a slow phone: it saved 10%
// of the download and made receipts and claims readable 0.8 s later, because the Stellar SDK that
// every page needs is most of the size. It also added a way to fail between saving a run and
// paying it, when new claim links exist only in the open tab. The wallet and passkey code, which
// most visitors never need, does load on demand.

function NotFound() {
  useTitle("Page not found");
  return (
    <div className="stack">
      <h1 className="big">Page not found</h1>
      <p className="muted">Start from the <Link to="/">front page</Link>.</p>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route path="/" element={<Landing />} />
      </Route>
      <Route element={<AppShell />}>
        <Route path="/app" element={<HomePage />} />
        <Route path="/demo" element={<DemoPage />} />
        <Route path="/new" element={<NewRunPage />} />
        <Route path="/run/:runId/check" element={<CheckPage />} />
        <Route path="/run/:runId/pay" element={<PayPage />} />
        <Route path="/run/:runId/fund" element={<FundPage />} />
        <Route path="/lock" element={<LockIntroPage />} />
        <Route path="/lock/new" element={<LockNewPage />} />
        <Route path="/lock/:id" element={<LockPage />} />
        <Route path="/judge" element={<JudgeCodePage />} />
        <Route path="/receive" element={<ReceivePage />} />
        <Route path="/rate" element={<RatePage />} />
        <Route path="/address" element={<AddressPage />} />
        <Route path="/proof" element={<ProofPage />} />
        <Route path="/reply/:runId/:entryIndex" element={<ReplyPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route element={<DocumentLayout />}>
        <Route path="/r/:runId" element={<ReceiptPage />} />
        <Route path="/c/:runId/:entryIndex" element={<ClaimPage />} />
      </Route>
    </Routes>
  );
}
