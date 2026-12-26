import { demoOrganizer, demoRunId } from "../deployment";

const KEY = "purse.localDemoOrganizer";

/** Someone running their own copy gets their own demo organizer; remember which one. */
export function rememberDemoOrganizer(address: string): void {
  try {
    if (address !== demoOrganizer()) window.localStorage.setItem(KEY, address);
  } catch {
    // Storage can be disabled; the hosted demo does not need it.
  }
}

/** Is this run paid by the demo server (not by a visitor's wallet)? */
export function isDemoRun(run: { organizer: string }): boolean {
  if (run.organizer === demoOrganizer()) return true;
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(KEY) === run.organizer;
  } catch {
    return false;
  }
}

export function isDemoOrSeeded(run: { id: bigint; organizer: string }): boolean {
  return isDemoRun(run) || (demoRunId() !== null && run.id === demoRunId());
}
