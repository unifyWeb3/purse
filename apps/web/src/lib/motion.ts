/**
 * Whether the front page may hide things before it shows them. Only when the browser can say when
 * something comes into view, and the visitor hasn't asked for less motion. Anything else, and
 * everything is simply there from the start.
 */
export function motionAllowed(w: { matchMedia?: (q: string) => { matches: boolean }; IntersectionObserver?: unknown }): boolean {
  if (typeof w.IntersectionObserver !== "function" || typeof w.matchMedia !== "function") return false;
  try {
    return !w.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
