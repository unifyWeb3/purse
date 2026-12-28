/**
 * Who claimed a prize, as far as this browser can tell. A claim link can be opened by several people,
 * and the page must not tell a stranger that the money is theirs.
 *
 * - `you`: the account that has it is the one this page just made or connected.
 * - `someone else`: this page tried to claim, and another account has it.
 * - `unknown`: the link was opened later. It may be the winner coming back, or anyone with the link.
 */
export type Claimant = "you" | "someone else" | "unknown";

export function claimant(tried: string | null, claimedTo: string | null): Claimant {
  if (tried === null) return "unknown";
  return claimedTo === null || claimedTo === tried ? "you" : "someone else";
}
