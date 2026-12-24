/**
 * What the forge says of a commit whose checks failed, for the tests of `factory/land/early.mjs`:
 * the workflow run behind the required check `test`, its jobs with their ids, and the output of
 * the failed one as `gh run view --log-failed` prints it. The rest is `mend-forge.ts`.
 */
import { jobsPath, logCall } from "../../factory/land/queue.mjs";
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

/** The jobs of the run: one passed, one failed. */
export const JOBS: GhReply = {
  match: ["api", jobsPath(REPOSITORY, RUN, 1)],
  stdout: `${JSON.stringify({
    jobs: [
      { id: 76, name: "linux-tests (1)", conclusion: "success" },
      { id: JOB, name: FAILED_JOB, conclusion: "failure" },
    ],
  })}\n`,
};

/** Everything the script asks about a commit whose required check failed; `main` passes it. */
export function red(
  commit: string,
  main: GhReply = commitAt("main", [{}]),
): GhReply[] {
  return [
    commitAt(commit, [{ how: "FAILURE" }]),
    main,
    runOf(commit, 1, "failure"),
    JOBS,
    logs(),
  ];
}
