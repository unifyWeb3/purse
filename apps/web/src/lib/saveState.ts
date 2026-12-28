/** Why the Save button on the new-run page can't be pressed yet, in words, or null when it can. */
export interface SaveFacts {
  saving: boolean;
  hasWallet: boolean;
  /** At least one winner has a dollar amount that was read. */
  hasAmount: boolean;
  /** A list is previewed and not added yet. */
  importing: boolean;
}

export function saveDisabledReason(f: SaveFacts): string | null {
  if (f.saving) return "Saving the run. Keep this page open.";
  if (f.importing) return "Add the list above, or cancel it, to go on";
  if (!f.hasAmount) return "Add a winner with a dollar amount first";
  if (!f.hasWallet) return "Connect a wallet to save";
  return null;
}

/**
 * Which button is the one primary button: connecting comes first, then saving. Never both. While a
 * list is previewed, its own button ("Add these winners") is the primary one.
 */
export function primaryAction(f: Pick<SaveFacts, "hasWallet" | "importing">): "connect" | "save" | "none" {
  if (f.importing) return "none";
  return f.hasWallet ? "save" : "connect";
}
