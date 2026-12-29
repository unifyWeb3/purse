import { useRef, type ReactNode } from "react";
import { Icon } from "./icons";

export interface How {
  /** What happens, in order. Three to five steps, each one line and at most one sentence more. */
  steps: { title: string; text?: ReactNode }[];
  /** What it can't do, or where to read more. */
  note?: ReactNode;
}

/** The top of every page in the app: what it is called, one plain line, and how it works behind a button. */
export function PageHead({ over, title, line, how, children }: { /** What this one is called, above the title. */ over?: string; title: string; line: ReactNode; how?: How; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        {over ? <p className="small muted page-over">{over}</p> : null}
        <h1 className="page-title" tabIndex={-1}>{title}</h1>
        <p className="muted">{line}</p>
      </div>
      {how || children ? <div className="page-head-actions">{children}{how ? <HowItWorks how={how} /> : null}</div> : null}
    </header>
  );
}

/** A native dialog brings the keyboard, Escape and focus with it. */
function HowItWorks({ how }: { how: How }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  return (
    <>
      <button type="button" className="btn" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog"><Icon name="help" />How it works</button>
      <dialog ref={dialog} className="how" aria-labelledby="how-title" onClick={(e) => e.target === dialog.current && close()}>
        <div className="dialog-body">
          <h2 id="how-title" className="h2">How it works</h2>
          <ol className="how-steps">
            {how.steps.map((s) => <li key={s.title}><strong>{s.title}</strong>{s.text ? <p>{s.text}</p> : null}</li>)}
          </ol>
          {how.note ? <p className="muted small">{how.note}</p> : null}
          <button type="button" className="btn" onClick={close}>Close</button>
        </div>
      </dialog>
    </>
  );
}
