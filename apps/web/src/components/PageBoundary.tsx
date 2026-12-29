import { Component, type ReactNode } from "react";

/** A page that breaks while drawing says so instead of going blank. Give it a new key per page. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="stack">
        <h1 className="page-title">This page stopped working</h1>
        <p>That is a mistake in Purse. What is on the network is unchanged. Load the page again to see it.</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>Load again</button>
      </div>
    );
  }
}
