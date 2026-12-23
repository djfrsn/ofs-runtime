/** The fixture's fixed times and markup strings, and the manifest it writes: which task and gate is which. */
import type { FixturePlugins } from "./plugins.js";

/** The fixture's clock: the last task runs on this day; "now" for the control room's tests. */
export const FIXTURE_NOW = Date.parse("2026-03-08T15:00:00.000Z");
export const DAY = 86_400_000;

/** The strings of the reply that holds markup (shown as text, never run or loaded). */
export const MARKUP_SCRIPT = "<script>alert(1)</script>";
export const MARKUP_IMAGE = '<img src="http://example.invalid/x">';

/**
 * The two documents the storefront factory's `plan` stage attaches (`x-ofs.documents`), written
 * by its agent as self-contained HTML.
 *
 * `design.html` is an ordinary one: headings, a list, a table and a link, so the converter that
 * gives a stage the text a reader sees has real markup to read. `mock.html` is the hostile case:
 * it holds a script that would rename the page, set a global on it and call another origin. It
 * must never run — the frame has an empty `sandbox` attribute and the policy allows no script,
 * no network and no form — and the browser test of the task page proves it.
 */
export const DESIGN_DOCUMENT = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8">',
  "<title>Gift message field</title>",
  "<style>body { font-family: system-ui; margin: 2rem; }</style>",
  "</head><body>",
  "<h1>Gift message field</h1>",
  "<p>A short message the buyer may add at checkout &mdash; optional, never required.</p>",
  "<h2>Rules</h2>",
  "<ul><li>At most 200 characters</li><li>Shown on the packing slip</li></ul>",
  "<table><tr><th>Field</th><th>Limit</th></tr>",
  "<tr><td>message</td><td>200</td></tr></table>",
  '<p>It sits under the <a href="https://example.invalid/checkout">checkout summary</a>.</p>',
  "</body></html>",
].join("\n");

/** The name of the document holding a script; the browser test opens exactly this one. */
export const MOCK_DOCUMENT_NAME = "mock.html";

export const MOCK_DOCUMENT = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8">',
  "<title>Checkout mock-up</title>",
  "<style>main { border: 1px solid #ccc; padding: 1rem; }</style>",
  "<script>",
  'document.title = "document script ran";',
  "window.__ofsDocumentScriptRan = true;",
  'try { window.top.document.title = "document script ran"; } catch (error) {}',
  'fetch("https://example.invalid/called-from-a-document");',
  "</script>",
  "</head><body>",
  "<main><h1>Checkout mock-up</h1><p>Gift message, then the order summary.</p></main>",
  "</body></html>",
].join("\n");

/** What the Improve view needs: which factory holds the signals, and which pattern is which. */
export interface FixtureImprove {
  /** The factory the signals and the proposals are in (docs-site). */
  factory: string;
  patterns: {
    /** Reaches the thresholds and has no proposal: the view shows its `ofs improve --pattern` command. */
    candidate: string;
    /** The roll-up of the candidate and the pattern under the thresholds. */
    rollup: string;
    /** Enough tasks, too few signals: it is listed under the other patterns. */
    underThreshold: string;
    /** The pattern both the refused and the open proposal were made on. */
    proposed: string;
  };
  proposals: { open: string; dismissed: string; refused: string };
}

export interface FixtureManifest {
  home: string;
  /** The ids of the synthetic plugins and of their views (`plugins.ts`). */
  plugins: FixturePlugins;
  now: string;
  factories: Record<
    "storefront" | "docs" | "release",
    { id: string; name: string }
  > & { bulk?: { id: string; name: string } };
  tasks: Record<string, string>;
  gates: Record<string, string>;
  injected: { unknownType: string; newerSchema: string };
  improve: FixtureImprove;
  large?: { bigTask: string; bulkTasks: number; bigTaskEvents: number };
}

export interface FixtureOptions {
  /** Also make the large case: 500 tasks in a third factory and one task with 5,000 events. */
  large?: boolean;
}
