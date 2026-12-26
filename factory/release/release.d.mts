import type { readLanded } from "../../src/ui/server/plans/landed.js";
import type { readPlans } from "../../src/ui/server/plans/read.js";
import type { planViews } from "../../src/ui/server/plans/view.js";

/** What reads the plan files; the built runtime's own when none is given. */
export interface PlanReader {
  readPlans: typeof readPlans;
  readLanded: typeof readLanded;
  planViews: typeof planViews;
}

type Released =
  | { result: "released"; version: string; commit: string; page?: string }
  | { result: "nothing"; reason: string };

/** Where the notes are written, from the top of the worktree. */
export const NOTES: string;

/** Every line that holds the version: the file, and what stands before the version and is it. */
export const PLACES: readonly (readonly [string, RegExp])[];

/** The text of a file with another version in those lines. */
export function withVersion(
  path: string,
  text: string,
  version: string,
): string;

/** Throws unless `released` is a child of `commit` that differs in the version alone. */
export function checkOnlyVersion(
  cwd: string,
  commit: string,
  released: string,
  version: string,
): void;

/** Releases the commit `cwd` is on, or goes on with its release. */
export function release(
  cwd: string,
  options?: { number?: string; reader?: PlanReader },
): Promise<Released>;
