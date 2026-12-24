/**
 * What the forge says of a commit whose checks failed, for the tests of `factory/land/early.mjs`:
 * the workflow run behind the required check `test`, its jobs with their ids, and the output of
 * the failed one as `gh run view --log-failed` prints it. The rest is `mend-forge.ts`.
 */
import {
  jobsPath,
  logCall,
  rerunCall,
  runsPath,
} from "../../factory/land/queue.mjs";
import { HOST, REPOSITORY } from "../../factory/poll/main.mjs";
import type { GhReply } from "../helpers/fake-gh.js";
import { commitAt, runOf } from "./mend-forge.js";

/** The workflow run `mend-forge.ts` gives every check. */
const RUN = 41;
const JOB = 77;
/** The job that failed, and the last line of its output. */
export const FAILED_JOB = "windows-tests (1)";
export const FAILED_LINE = "AssertionError: the pattern is case-sensitive";

/** The output of the failed job: `count` lines before the one that matters. */
export function logs(count = 1): GhReply {
  const line = (text: string) =>
    `${FAILED_JOB}\tTests\t2026-12-24T01:02:03.4567890Z ${text}\n`;
  const before = Array.from({ length: count }, (_, i) => line(`line ${i}`));
  return {
    match: logCall(HOST, REPOSITORY, JOB),
    stdout: `${before.join("")}${line(`\u001B[31m${FAILED_LINE}\u001B[39m`)}`,
  };
}

/** How a job that did not pass ended. */
export type Ended = "failure" | "cancelled" | "timed_out";

/** The jobs of one attempt of the run: one passed, one ended as `how`, 18 minutes after its start. */
function jobs(attempt: number, how: Ended): GhReply {
  return {
    match: ["api", jobsPath(REPOSITORY, RUN, attempt)],
    stdout: `${JSON.stringify({
      jobs: [
        { id: 76, name: "linux-tests (1)", conclusion: "success" },
        {
          id: JOB,
          name: FAILED_JOB,
          conclusion: how,
          started_at: "2026-12-24T19:12:00Z",
          completed_at: "2026-12-24T19:30:05Z",
        },
      ],
    })}\n`,
  };
}

/** Everything the script asks about a commit whose required check failed; `main` passes it. */
export function red(
  commit: string,
  main: GhReply = commitAt("main", [{}]),
  how: Ended = "failure",
): GhReply[] {
  return [
    commitAt(commit, [{ how: "FAILURE" }]),
    main,
    runOf(commit, 1, "failure"),
    jobs(1, how),
    logs(),
  ];
}

/** The same after its failed job, which first ended as `first`, ran again and failed. */
export function redTwice(
  commit: string,
  first: Ended = "failure",
  main?: GhReply,
): GhReply[] {
  return [
    runOf(commit, 2, "failure"),
    jobs(2, "failure"),
    ...red(commit, main, first),
  ];
}

/** The commit while its job that was cut off runs again. */
export function runningAgain(commit: string): GhReply[] {
  return [
    commitAt(commit, [{ running: true }]),
    runOf(commit, 2),
    jobs(1, "cancelled"),
  ];
}

/** The commit after its job that was cut off ran again and passed. */
export function greenAgain(commit: string): GhReply[] {
  return [
    commitAt(commit, [{}]),
    runOf(commit, 2, "success"),
    jobs(1, "cancelled"),
  ];
}

/**
 * The commit with two workflows that both failed, when only the first was run again, and passed:
 * the required check `docs` is of the second one, in its first attempt.
 */
export function halfRerun(commit: string): GhReply[] {
  const other = RUN + 1;
  const status = "completed";
  return [
    commitAt(commit, [{}, { name: "docs", how: "FAILURE", run: other }]),
    commitAt("main", [{}, { name: "docs" }]),
    {
      match: ["api", runsPath(REPOSITORY, commit)],
      stdout: JSON.stringify({
        workflow_runs: [
          { id: RUN, run_attempt: 2, status, conclusion: "success" },
          { id: other, run_attempt: 1, status, conclusion: "failure" },
        ],
      }),
    },
    {
      match: ["api", jobsPath(REPOSITORY, other, 1)],
      stdout: JSON.stringify({
        jobs: [{ id: 78, name: "docs", conclusion: "failure" }],
      }),
    },
    jobs(1, "cancelled"),
  ];
}

/** The words of the call that has the forge run the failed jobs again. */
export const RERUN = rerunCall(HOST, REPOSITORY, RUN);

/** The forge refuses that call and says `why`. */
export const refuses = (why: string): GhReply => ({
  match: RERUN,
  stderr: `run ${RUN} cannot be rerun; ${why}\n`,
  exitCode: 1,
});
