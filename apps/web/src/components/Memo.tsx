import { memoAttribution, memoDirectoryUrl, memoLicenseUrl, memoMeta } from "../lib/blocklist";

/** Attribution that must sit next to every memo check result (contract-api §8). */
export function MemoAttribution() {
  return (
    <p className="attrib">
      Memo-required directory: <a href={memoDirectoryUrl} target="_blank" rel="noreferrer noopener">StellarExpert Open Directory</a>{" "}
      (tag: memo-required), snapshot {memoMeta.snapshotDate} · <a href="https://stellar.expert" target="_blank" rel="noreferrer noopener">stellar.expert</a>.
      Not real-time and not a guarantee: an address missing from the list may still need a memo.{" "}
      <a href={memoLicenseUrl} target="_blank" rel="noreferrer noopener">Data license (MIT)</a>
      <span className="sr-only"> — {memoAttribution}</span>
    </p>
  );
}
