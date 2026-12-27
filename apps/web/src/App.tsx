import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useTitle } from "./components/ui";
import Landing from "./pages/Landing";
import NewRunPage from "./pages/NewRun";
import ReceiptPage from "./pages/Receipt";
import CheckPage from "./pages/Check";
import PayPage from "./pages/Pay";
import ClaimPage from "./pages/Claim";
import { Link } from "react-router-dom";

function NotFound() {
  useTitle("Page not found");
  return (
    <div className="stack">
      <h1 className="big">Page not found</h1>
      <p className="muted">Start from the <Link to="/">runs page</Link>.</p>
    </div>
  );
}

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/new" element={<NewRunPage />} />
        <Route path="/r/:runId" element={<ReceiptPage />} />
        <Route path="/run/:runId/check" element={<CheckPage />} />
        <Route path="/run/:runId/pay" element={<PayPage />} />
        <Route path="/c/:runId/:entryIndex" element={<ClaimPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  );
}
