import type { ReactNode } from "react";
import { CLAIM_DAYS } from "../lib/draft";
import type { WinnerInput, WinnerIssues } from "../lib/winnerList";
import { FieldMessage } from "./FieldMessage";

export interface WinnerRowValue extends WinnerInput {
  key: number;
  days: number;
}

type FieldName = keyof WinnerIssues;

interface Props {
  number: number;
  row: WinnerRowValue;
  /** Problems to show now: a field is checked once it has been left, or after Save was pressed. */
  errors: WinnerIssues;
  warnings: WinnerIssues;
  onChange: (patch: Partial<WinnerRowValue>) => void;
  onLeave: (field: FieldName) => void;
  onRemove: (() => void) | null;
}

/** One winner in the list: who, how many dollars, and where the prize goes. */
export function WinnerRow({ number, row, errors, warnings, onChange, onLeave, onRemove }: Props) {
  const id = (field: FieldName | "days") => `${field}-${row.key}`;
  /** What ties a field to its message, for sight and for screen readers. */
  const checked = (field: FieldName) => ({
    "aria-invalid": errors[field] ? (true as const) : undefined,
    "aria-describedby": errors[field] || warnings[field] ? `${id(field)}-message` : undefined,
    onBlur: () => onLeave(field),
  });
  const message = (field: FieldName): ReactNode => <FieldMessage id={`${id(field)}-message`} error={errors[field]} warning={warnings[field]} />;

  return (
    <div className="builder-row" role="group" aria-label={`Winner ${number}`}>
      <div className="field">
        <label className="top-label" htmlFor={id("label")}>Winner</label>
        <input id={id("label")} type="text" value={row.label} maxLength={200} placeholder="1st place, Team Baobab" {...checked("label")} onChange={(e) => onChange({ label: e.target.value })} />
        {message("label")}
      </div>
      <div className="field">
        <label className="top-label" htmlFor={id("usd")}>Prize in US dollars</label>
        <input id={id("usd")} type="text" inputMode="decimal" value={row.usd} placeholder="e.g. 400.00" {...checked("usd")} onChange={(e) => onChange({ usd: e.target.value })} />
        {message("usd")}
      </div>
      <fieldset className="field plain">
        <legend className="lbl top-label">Where it goes</legend>
        <div className="radios">
          <label><input type="radio" name={`mode-${row.key}`} checked={row.mode === "address"} onChange={() => onChange({ mode: "address" })} /> A Stellar address</label>
          <label><input type="radio" name={`mode-${row.key}`} checked={row.mode === "claim"} onChange={() => onChange({ mode: "claim" })} /> No wallet: a claim link</label>
        </div>
        {row.mode === "address" ? (
          <>
            <input type="text" className="mono" aria-label={`Address for winner ${number}`} value={row.address} placeholder="G… or M…" autoComplete="off" spellCheck={false} {...checked("address")} onChange={(e) => onChange({ address: e.target.value })} />
            {message("address")}
          </>
        ) : (
          <div className="row">
            <label className="plain-label" htmlFor={id("days")}>They can claim it for</label>
            <select id={id("days")} className="auto" value={row.days} onChange={(e) => onChange({ days: Number(e.target.value) })}>
              {CLAIM_DAYS.map((d) => <option key={d} value={d}>{d} {d === 1 ? "day" : "days"}</option>)}
            </select>
          </div>
        )}
      </fieldset>
      {onRemove ? <button type="button" className="btn small remove" aria-label={`Remove winner ${number}`} onClick={onRemove}>Remove</button> : null}
    </div>
  );
}
