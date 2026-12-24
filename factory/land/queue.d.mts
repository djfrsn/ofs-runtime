/** The longest reason written to the outputs, in characters. */
export const REASON_LIMIT: number;

/** The GraphQL query that reads the pull request and its place in the queue. */
export const READ: string;

/** The GraphQL mutation that adds the pull request to the queue. */
export const ADD: string;

/** The GraphQL mutation that merges the pull request (LAND_BY=merge). */
export const MERGE: string;

/** The GraphQL query that reads the checks of the commit a removal names. */
export const CHECKS: string;

/** The GraphQL query that reads whether somebody turned the pull request into a draft. */
export const DRAFTED: string;

/** The words of `gh` that take a pull request out of draft. */
export function readyCall(url: string): string[];

/** The words of `gh` that print the output of a job's failed steps. */
export function logCall(
  host: string,
  repo: string,
  job: number | string,
): string[];

/** Where the forge lists the workflow runs of a commit, each with its `run_attempt`. */
export function runsPath(repo: string, head: string): string;

/** Where the forge lists the jobs of one attempt of a workflow run. */
export function jobsPath(
  repo: string,
  run: number | string,
  attempt: number,
): string;

/** The words of `gh` that have the forge run the failed jobs of a workflow run again. */
export function rerunCall(
  host: string,
  repo: string,
  run: number | string,
): string[];
