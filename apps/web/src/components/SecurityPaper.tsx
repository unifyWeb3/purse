import { useId } from "react";

/**
 * The paper a receipt is printed on: fine lines that hide a word. On a cheque, a photocopier brings
 * it out. Here it comes out when the numbers on the paper aren't the recorded ones.
 */
export function SecurityPaper({ altered }: { altered: boolean }) {
  const id = useId();
  const at = (name: string) => `url(#${id}${name})`;
  const word = (ground: string, ink: string) => (
    <>
      <rect width="250" height="176" fill={ground} />
      <g fill={ink}><text x="6" y="74">VOID</text><text x="-119" y="162">VOID</text><text x="131" y="162">VOID</text></g>
    </>
  );
  return (
    <svg className={`paper-print${altered ? " altered" : ""}`} aria-hidden="true">
      <defs>
        <pattern id={`${id}lines`} width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 1h4" /></pattern>
        {/* Not in the page of a genuine receipt at all, so nothing that reads the page's text finds it there. */}
        {altered ? (
          <>
            <pattern id={`${id}shifted`} width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 1h4" className="hidden-word" /></pattern>
            <pattern id={`${id}words`} width="250" height="176" patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">{word("#000", "#fff")}</pattern>
            <pattern id={`${id}gaps`} width="250" height="176" patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">{word("#fff", "#000")}</pattern>
            <mask id={`${id}word`}><rect width="100%" height="100%" fill={at("words")} /></mask>
            <mask id={`${id}rest`}><rect width="100%" height="100%" fill={at("gaps")} /></mask>
          </>
        ) : null}
      </defs>
      <rect width="100%" height="100%" fill={at("lines")} mask={altered ? at("rest") : undefined} />
      {altered ? <rect width="100%" height="100%" fill={at("shifted")} mask={at("word")} /> : null}
    </svg>
  );
}
