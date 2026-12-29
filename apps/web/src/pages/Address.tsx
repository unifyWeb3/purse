import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { Chip, Empty, Skeleton, useTitle } from "../components/ui";
import { PageHead, type How } from "../components/PageHead";
import { MemoAttribution } from "../components/Memo";
import { deployment } from "../deployment";
import { accountVerdict, isCompleteAddress, looksLikeSecret, problemVerdict, readAddressInput, type Verdict } from "../lib/addressVerdict";
import { checkDestination } from "../lib/readiness";

const HOW: How = {
  steps: [
    { title: "Paste an address", text: "A wallet address starts with G. An M address carries an ID." },
    { title: "Purse looks it up", text: "On testnet, and in a list of exchange addresses that need a memo." },
    { title: "Read the answer", text: "It says what to do next." },
  ],
  note: "This site checks the address, not the contract.",
};

type State =
  | { kind: "empty" }
  | { kind: "checking"; address: string }
  | { kind: "answer"; verdict: Verdict; address?: string; retry?: string };

/** An address in the link, as in /address#G... It stays in the fragment, so no server sees it. */
function addressFromHash(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

export default function AddressPage() {
  useTitle("Address check");
  const [text, setText] = useState("");
  const [state, setState] = useState<State>({ kind: "empty" });
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  /** Asks about whatever is in `raw`. A secret key is dropped here and never reaches the state. */
  const check = useCallback(async (raw: string) => {
    const turn = ++latest.current;
    const read = readAddressInput(raw);
    if (read.kind === "secret") {
      setText("");
      setState({ kind: "answer", verdict: problemVerdict(read) });
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      field.current?.focus();
      return;
    }
    if (read.kind !== "account") {
      setState({ kind: "answer", verdict: problemVerdict(read) });
      return;
    }
    setState({ kind: "checking", address: read.address });
    const result = await checkDestination({ destination: read.destination, label: "", deadline: 0 });
    if (turn !== latest.current) return; // a newer question was asked meanwhile
    setState({ kind: "answer", verdict: accountVerdict(read, result), address: read.address, retry: result.status === "error" ? raw : undefined });
  }, []);

  // A link may carry the address. This runs when the page opens and when only the fragment changes.
  useEffect(() => {
    function fromLink() {
      const linked = addressFromHash();
      if (linked === "") return;
      if (!looksLikeSecret(linked)) setText(linked);
      void check(linked);
    }
    fromLink();
    window.addEventListener("hashchange", fromLink);
    return () => window.removeEventListener("hashchange", fromLink);
  }, [check]);

  function change(value: string) {
    if (looksLikeSecret(value)) return void check(value);
    latest.current++; // an answer for the old text is no longer an answer
    setText(value);
    setState((s) => (s.kind === "empty" ? s : { kind: "empty" }));
  }
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text");
    if (looksLikeSecret(pasted)) {
      e.preventDefault(); // it never enters the box
      void check(pasted);
    } else if (isCompleteAddress(pasted)) {
      // Let the paste happen, then ask about what is in the box.
      requestAnimationFrame(() => void check(field.current?.value ?? pasted));
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void check(text);
  }

  function tryOne(address: string) {
    setText(address);
    void check(address);
  }

  const sample = deployment.sampleWinners;
  const busy = state.kind === "checking";
  return (
    <div className="stack-lg">
      <PageHead title="Address check" line="See if an address can receive a prize before you pay it." how={HOW} />
      <div className="stack-lg narrow">

      <form className="panel" onSubmit={submit} noValidate>
        <div className="panel-body stack">
          <div className="field">
            <label htmlFor="address-input">Stellar address</label>
            <input
              id="address-input"
              ref={field}
              type="text"
              className="mono"
              value={text}
              placeholder="G… or M…"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby="address-help"
              onChange={(e) => change(e.target.value)}
              onPaste={paste}
            />
            <span id="address-help" className="hint">Starts with G or M. Checked on Stellar testnet. Nothing is sent.</span>
          </div>
          <div className="row">
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Checking…" : "Check address"}</button>
            {sample ? (
              <p className="small">
                Or try <button type="button" className="btn link" onClick={() => tryOne(sample.walletA)}>a personal wallet</button> or <button type="button" className="btn link" onClick={() => tryOne(sample.exchangeBlocked)}>an exchange's deposit address</button>.
              </p>
            ) : null}
          </div>
        </div>
      </form>

      <section aria-label="Answer" role="status">
        {state.kind === "empty" ? (
          <Empty><p>The answer and what to do next show here. Paste an address above.</p></Empty>
        ) : state.kind === "checking" ? (
          <div className="stack">
            <p>Looking up this address on testnet…</p>
            <Skeleton height={20} width="70%" />
          </div>
        ) : (
          <div className={`panel answer-panel ${state.verdict.tone}`}>
            <div className="panel-body stack">
              <Chip tone={state.verdict.tone}><strong>{state.verdict.label}</strong></Chip>
              <p className="lead">{state.verdict.answer}</p>
              <p>{state.verdict.next}</p>
              {state.address ? <p className="mono small muted">{state.address}</p> : null}
              {state.retry ? <div><button type="button" className="btn" onClick={() => void check(state.retry!)}>Try again</button></div> : null}
            </div>
          </div>
        )}
      </section>

      <MemoAttribution />
      </div>
    </div>
  );
}
