import memoData from "../data/memo-required.json";
import licenseUrl from "../data/STELLAR-EXPERT-OPEN-DIRECTORY-LICENSE.txt?url";

export interface MemoDirectoryEntry {
  address: string;
  name?: string;
  domain?: string;
  tags?: string[];
}

export interface MemoDirectoryMeta {
  source: string;
  tag: string;
  sourceUrl: string;
  directoryUrl: string;
  repository: string;
  snapshotDate: string;
  count: number;
  attribution: string;
  license: string;
  licenseFile: string;
  repositoryCommit: string;
  disclaimer: string;
}

const entries = (memoData.accounts ?? []) as MemoDirectoryEntry[];
const byAddress = new Map<string, MemoDirectoryEntry>();
for (const entry of entries) {
  if (typeof entry.address === "string" && entry.address.length > 0) {
    byAddress.set(entry.address.toUpperCase(), entry);
  }
}

export const memoMeta = memoData.meta as MemoDirectoryMeta;
export const memoLicenseUrl = licenseUrl;
export const memoAttribution = memoMeta.attribution;
export const memoDirectoryUrl = memoMeta.directoryUrl;
export const memoSnapshotDate = memoMeta.snapshotDate;

/** True when a G… account is in the bundled memo-required snapshot. */
export function isMemoRequiredAddress(address: string | null | undefined): boolean {
  if (!address) return false;
  return byAddress.has(address.trim().toUpperCase());
}

/** Directory record for a G… account, if present. */
export function memoEntryFor(address: string): MemoDirectoryEntry | null {
  return byAddress.get(address.trim().toUpperCase()) ?? null;
}

export function memoDirectoryCount(): number {
  return byAddress.size;
}
