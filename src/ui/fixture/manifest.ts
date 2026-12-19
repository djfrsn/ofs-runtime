/** The fixture's fixed times and markup strings, and the manifest it writes: which task and gate is which. */
/** The fixture's clock: the last task runs on this day; "now" for the control room's tests. */
export const FIXTURE_NOW = Date.parse("2026-03-08T15:00:00.000Z");
export const DAY = 86_400_000;

/** The strings of the reply that holds markup (shown as text, never run or loaded). */
export const MARKUP_SCRIPT = "<script>alert(1)</script>";
export const MARKUP_IMAGE = '<img src="http://example.invalid/x">';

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
