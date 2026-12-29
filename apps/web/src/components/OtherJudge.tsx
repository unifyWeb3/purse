import { useState } from "react";
import { rememberChecked, wasChecked } from "../lib/checkedJudges";
import { checkMark } from "../lib/judgeCode";
import { Chip, CopyButton } from "./ui";

/**
 * Is another judge real? One is enough, if they score too, and only a person they know can say so.
 * `among` narrows it to the judges who can still help, once some never scored.
 */
export function OtherJudge({ names, marks, seat, among, label, onChecked }: { names: string[]; marks: string[]; seat: number; among?: number[]; label: string; onChecked?: () => void }) {
  const [text, setText] = useState("");
  const found = text.trim() === "" ? null : checkMark(text, marks, seat);
  const useful = found?.kind === "judge" && (!among || among.includes(found.seat));
  const known = marks.flatMap((m, i) => (i !== seat && (!among || among.includes(i)) && wasChecked(m) ? [names[i]] : []));
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="other-mark">{label}</label>
        <input id="other-mark" type="text" className="mono" value={text} placeholder="0410 10d0 9f3a 22b7 c1e4" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-describedby="other-mark-help" aria-invalid={found?.kind === "nobody" ? true : undefined}
          onChange={(e) => {
            const read = checkMark(e.target.value, marks, seat);
            setText(e.target.value);
            if (read.kind !== "judge" || (among && !among.includes(read.seat))) return;
            rememberChecked(marks[read.seat]);
            onChecked?.();
          }} />
        <span id="other-mark-help" className="hint">The sponsor named the judges. If the sponsor made up all the others who score, the sponsor could work out your scores. One real judge who scores too prevents that. Ask one you know for the mark on their own screen, in a call or a chat, and paste it here.</span>
      </div>
      <div role="status">
        {found === null ? (known.length > 0 ? <Chip tone="ok">You have checked {known.join(" and ")}.</Chip> : null)
          : found.kind === "judge" && useful ? <Chip tone="ok">That is {names[found.seat]}&rsquo;s mark. {among ? "" : `If ${names[found.seat]} scores too and doesn't help anyone, `}{among ? "Unless they help, nobody can work out your scores." : "nobody can work out your scores."}</Chip>
          : found.kind === "judge" ? <Chip tone="warn">{names[found.seat]} never scored, so that doesn&rsquo;t help here. Check a judge who did.</Chip>
          : found.kind === "own" ? <Chip tone="warn">That is your own mark. Ask another judge for theirs.</Chip>
          : found.kind === "nobody" ? <Chip tone="bad">No judge of this lock has that mark. Don&rsquo;t go on before you know why.</Chip>
          : <Chip tone="muted">A mark has 20 letters and digits, 0 to 9 and a to f.</Chip>}
      </div>
      <p className="small row">Your own mark: <span className="mono">{marks[seat]}</span> <CopyButton text={marks[seat]} label="Copy my mark" /></p>
    </div>
  );
}
