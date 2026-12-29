import { useState } from "react";
import { checkMark } from "../lib/judgeCode";
import { Chip, CopyButton } from "./ui";

/** Before a judge seals: is another judge real? One is enough, and only a person they know can say so. */
export function OtherJudge({ names, marks, seat }: { names: string[]; marks: string[]; seat: number }) {
  const [text, setText] = useState("");
  const found = text.trim() === "" ? null : checkMark(text, marks, seat);
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="other-mark">First, check that another judge is real</label>
        <input id="other-mark" type="text" className="mono" value={text} placeholder="0410 10d0 9f3a 22b7 c1e4" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-describedby="other-mark-help" aria-invalid={found?.kind === "nobody" ? true : undefined} onChange={(e) => setText(e.target.value)} />
        <span id="other-mark-help" className="hint">The sponsor named the judges. If the sponsor made up all the others, the sponsor could work out your scores. One real judge prevents that. Ask one you know for the mark on their own screen, in a call or a chat, and paste it here.</span>
      </div>
      <div role="status">
        {found === null ? null
          : found.kind === "judge" ? <Chip tone="ok">That is {names[found.seat]}&rsquo;s mark. Unless {names[found.seat]} helps, nobody can work out your scores.</Chip>
          : found.kind === "own" ? <Chip tone="warn">That is your own mark. Ask another judge for theirs.</Chip>
          : found.kind === "nobody" ? <Chip tone="bad">No judge of this lock has that mark. Don&rsquo;t score before you know why.</Chip>
          : <Chip tone="muted">A mark has 20 letters and digits, 0 to 9 and a to f.</Chip>}
      </div>
      <p className="small row">Your own mark: <span className="mono">{marks[seat]}</span> <CopyButton text={marks[seat]} label="Copy my mark" /></p>
    </div>
  );
}
