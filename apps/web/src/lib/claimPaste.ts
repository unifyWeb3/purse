import { StrKey } from "@stellar/stellar-sdk";
import { parseEntryIndexParam, parseRunIdParam } from "./client";

export type PastedLink =
  | { ok: true; /** A path on this site, with the link's key after #. */ path: string }
  | { ok: false; problem: string };

/**
 * Find a claim link in whatever a winner pasted: the link alone, or a whole message with it inside.
 * Only the run, the prize and the key are taken, and the page opens on this site whatever host was in
 * the text. The key is never stored, logged or shown.
 */
export function readClaimLink(pasted: string): PastedLink {
  const text = pasted.trim();
  if (text === "") return { ok: false, problem: "Paste the link you were sent." };
  const match = /\/c\/(\d{1,20})\/(\d{1,10})(?:#([A-Z2-7]*))?/.exec(text);
  if (!match) {
    return /\/r\/\d+/.test(text)
      ? { ok: false, problem: "That's a receipt, which anyone can read. A claim link has /c/ in it. Ask the organizer for yours." }
      : { ok: false, problem: "There is no claim link in that. It looks like purse-lime.vercel.app/c/1234/0#S…" };
  }
  const [, run, entry, key] = match;
  if (parseRunIdParam(run) === null || parseEntryIndexParam(entry) === null) return { ok: false, problem: "That link's numbers aren't right. Ask the organizer to send it again." };
  if (!key || !StrKey.isValidEd25519SecretSeed(key)) return { ok: false, problem: "The part after # is missing or cut off, and it is needed to claim. Copy the whole link." };
  return { ok: true, path: `/c/${run}/${entry}#${key}` };
}
