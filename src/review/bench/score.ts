/**
 * Scoring one review of one benchmark case, in code. A planted bug is caught when the verdict is
 * `changes_requested` and one finding names the bug's file and a line in its range, widened by
 * the suite's tolerance. On a clean case anything but `approved` is a false alarm.
 */
import type { ReviewResult } from "../prompt.js";
import type { BenchCase } from "./suite.js";

export type ReviewFinding = ReviewResult["findings"][number];

export type ReviewOutcome =
  /** Planted: changes requested with a finding at the bug. */
  | "caught"
  /** Planted: approved. */
  | "missed"
  /** Planted: changes requested, but no finding at the bug's file and lines. */
  | "wrong-location"
  /** Clean: approved. */
  | "clean-approved"
  /** Clean: changes requested. */
  | "false-alarm"
  /** A replayed round (plain files) without a key: reviewed, with no expected outcome. */
  | "replayed"
  /** Plain files with a key that lists defects: scored per defect (`key-score.ts`). */
  | "scored"
  /** No valid review result (after the one retry). Counts as not caught, or as a false alarm on a clean case. */
  | "error";

function normalizePath(p: string): string {
  return p.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

/** A path as a reviewer may write it: `./x`, `b/x`, `a/x`, or with a workspace prefix ending in the path. */
export function sameFile(found: string, expected: string): boolean {
  const f = normalizePath(found);
  const e = normalizePath(expected);
  if (f === e) return true;
  if (/^[ab]\/./.test(f) && f.slice(2) === e) return true;
  // An absolute or longer path that ends in the expected one at a path boundary.
  return f.endsWith(`/${e}`);
}

function isCatch(
  result: ReviewResult,
  bug: NonNullable<BenchCase["bug"]>,
  tolerance: number,
): boolean {
  if (result.verdict !== "changes_requested") return false;
  const [first, last] = bug.lines;
  return result.findings.some(
    (f) =>
      sameFile(f.file, bug.file) &&
      f.line >= first - tolerance &&
      f.line <= last + tolerance,
  );
}

export function scoreReview(
  benchCase: Pick<BenchCase, "bug">,
  result: ReviewResult | undefined,
  tolerance: number,
): ReviewOutcome {
  if (result === undefined) return "error";
  if (benchCase.bug === undefined)
    return result.verdict === "approved" ? "clean-approved" : "false-alarm";
  if (result.verdict === "approved") return "missed";
  return isCatch(result, benchCase.bug, tolerance)
    ? "caught"
    : "wrong-location";
}
