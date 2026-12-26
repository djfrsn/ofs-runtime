import type { Failure, Run } from "../land/runs.mjs";

/** The forge the watch asks, and the repository there. */
export const HOST: string;
export const REPOSITORY: string;

/** What began to fail in one run of main and still fails. */
export interface Broken {
  run: Run;
  failures: Failure[];
  /** The tested run before it. */
  before: Run | undefined;
}

/** Where the forge lists the commits from one to another. */
export function comparePath(from: string, to: string): string;

/** What is broken on main and since when, from its runs, newest first. */
export function brokenOf(
  runs: readonly Run[],
  failures: (run: Run) => Failure[],
): Broken[];

/** The item of one repair, with the commits that landed since the tested run before. */
export function itemOf(
  broken: Broken,
  landings: readonly { sha: string; title: string }[],
): { key: string; ticket: string; request: string; criteria: string[] };
