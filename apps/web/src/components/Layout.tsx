import { Notice } from "./ui";

/** The three frames a page can have. The app has the navigation, the site has the front page's short one, a document has none. */
export { AppShell } from "./AppShell";
export { DocumentLayout } from "./DocumentLayout";
export { SiteLayout } from "./SiteLayout";

export function NotLive() {
  return (
    <Notice tone="warn" title="Purse isn't live on testnet yet.">
      The contract hasn't been deployed, so there is nothing to read. Nothing on this page is made up.
    </Notice>
  );
}
