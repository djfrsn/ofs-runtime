/**
 * What the forge says of the browser suite, for the tests of `factory/land/browser.mjs`: the runs
 * of the workflow on a commit and on main, their jobs, and the report of a part that failed, as
 * `gh run download` fetches it. The required checks are `mend-forge.ts`'s.
 */
import {
  mainRunsPath,
  reportCall,
  startCall,
} from "../../factory/land/browser.mjs";
import {
  jobsPath,
  logCall,
  rerunCall,
  runsPath,
} from "../../factory/land/queue.mjs";
import { HOST, REPOSITORY } from "../../factory/poll/main.mjs";
import type { Json } from "../../src/model/types.js";
import type { GhReply } from "../helpers/fake-gh.js";

/** The browser run of the task's branch, and one of main. */
const RUN = 91;
const MAIN_RUN = 71;
const PATH = ".github/workflows/browser.yml";

export const runUrl = `https://${HOST}/${REPOSITORY}/actions/runs/${RUN}`;
/** A failed test as the outputs name it, and what it said. */
export const testNamed = (title: string) =>
  `test/browser/next/tasks.test.ts > ${title}`;
export const errorOf = (title: string) => `AssertionError: ${title} is cut off`;

type How = "success" | "failure" | "cancelled";

interface Ran {
  /** Left out: it goes on. */
  how?: How;
  attempt?: number;
}

const says = (path: string, body: Json): GhReply => ({
  match: ["api", path],
  stdout: JSON.stringify(body),
});

const run = (id: number, head: string, { how, attempt = 1 }: Ran) => ({
  id,
  path: PATH,
  head_sha: head,
  html_url: `https://${HOST}/${REPOSITORY}/actions/runs/${id}`,
  run_attempt: attempt,
  status: how === undefined ? "in_progress" : "completed",
  conclusion: how ?? null,
});

/** The forge lists the browser run of the commit; without `ran`, only a run of another workflow. */
export const listed = (commit: string, ran?: Ran): GhReply =>
  says(runsPath(REPOSITORY, commit), {
    workflow_runs: [
      {
        id: 41,
        path: ".github/workflows/ci.yml",
        run_attempt: 1,
        status: "completed",
        conclusion: "success",
      },
      ...(ran === undefined ? [] : [run(RUN, commit, ran)]),
    ],
  });

/** The browser runs of main, newest first: the commit of each and how it ended. */
export const mainRan = (runs: ({ commit: string } & Ran)[]): GhReply =>
  says(mainRunsPath, {
    workflow_runs: runs.map(({ commit, ...ran }, at) =>
      run(MAIN_RUN - at, commit, ran),
    ),
  });

/** The jobs of an attempt whose second part ended as `how`, and the report of that part. */
function failedPart(
  id: number,
  attempt: number,
  titles: readonly string[],
  how: "failure" | "cancelled" = "failure",
): GhReply[] {
  const times = {
    started_at: "2026-12-25T05:07:00Z",
    completed_at: "2026-12-25T05:36:00Z",
  };
  return [
    says(jobsPath(REPOSITORY, id, attempt), {
      jobs: [
        { id: 1, name: "browser-tests (1)", conclusion: "success", ...times },
        { id: 2, name: "browser-tests (2)", conclusion: how, ...times },
        { id: 3, name: "test-browser", conclusion: "failure", ...times },
      ],
    }),
    {
      match: logCall(HOST, REPOSITORY, 2),
      stdout:
        "browser-tests (2)\tBrowser tests\t2026-12-25T05:36:00Z No space left\n",
    },
    titles.length === 0
      ? {
          match: reportCall(id, 2),
          stderr: "no valid artifacts found to download\n",
          exitCode: 1,
        }
      : {
          match: reportCall(id, 2),
          download: {
            name: "vitest-report.json",
            text: JSON.stringify({
              testResults: [
                {
                  name: "/home/runner/work/x/x/test/browser/next/tasks.test.ts",
                  status: "failed",
                  message: "",
                  assertionResults: [
                    { status: "passed", fullName: "another" },
                    ...titles.map((title) => ({
                      status: "failed",
                      fullName: title,
                      failureMessages: [
                        `\u001B[31m${errorOf(title)}\u001B[39m\n    at a line`,
                      ],
                    })),
                  ],
                },
              ],
            }),
          },
        },
  ];
}

/** The commit's browser run failed on these tests; with none, its part left no report. */
export const browserRed = (
  commit: string,
  titles: readonly string[],
  {
    attempt = 1,
    how,
  }: { attempt?: number; how?: "failure" | "cancelled" } = {},
): GhReply[] => [
  listed(commit, { how: "failure", attempt }),
  ...failedPart(RUN, attempt, titles, how),
  ...(attempt > 1 ? failedPart(RUN, attempt - 1, titles, how) : []),
];

/** The browser run of main at the commit failed on these tests. */
export const mainRed = (
  commit: string,
  titles: readonly string[],
): GhReply[] => [
  mainRan([{ commit, how: "failure" }]),
  ...failedPart(MAIN_RUN, 1, titles),
];

/** The words that have the forge run the failed jobs again, and those that start the workflow. */
export const BROWSER_RERUN = rerunCall(HOST, REPOSITORY, RUN);
export const starts = (branch: string): GhReply => ({
  match: startCall(branch),
});
/** Whether a call starts the workflow. */
export const isStart = (args: readonly string[]) =>
  args[0] === "workflow" && args[1] === "run";
