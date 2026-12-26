/**
 * The forge's runs of the workflow `ci` as the fake `gh` plays them, for the tests of what reads them
 * by `factory/land/runs.mjs`: the watch, the mending, the checks before a landing, and the scripts
 * that print the tested commit and the trial's numbers.
 */
import { jobsPath, logCall, rerunCall } from "../../factory/land/queue.mjs";
import {
  askedRunsPath,
  HOST,
  mainRunsPath,
  REPOSITORY,
  reportCall,
  type Run,
  runPath,
  suspectRunsPath,
} from "../../factory/land/runs.mjs";
import type { Json } from "../../src/model/types.js";
import type { GhReply } from "../helpers/fake-gh.js";

/** A run as a test writes it: `red` names what failed, and without it the run is green. */
export interface MadeRun {
  id: number;
  sha: string;
  red?: Red[];
  /** Left out: the first. */
  attempt?: number;
  /** Left out: it has ended. */
  going?: boolean;
  /** Dropped by the forge for a newer commit. */
  dropped?: boolean;
  at?: string;
  title?: string;
}

/** A failed test of one part of a run, or a failed step of a job. */
export type Red =
  | { job: string; part: string; file: string; test: string }
  | { job: string; step: string };

/** A test that failed on Windows only, one of the browser, and a build that failed. */
export const onWindows = (file: string, test = "it works"): Red => ({
  job: "windows-tests (3)",
  part: "gate-windows-3",
  file,
  test,
});
export const inBrowser = (file: string, test = "it opens"): Red => ({
  job: "browser-tests (2)",
  part: "browser-2",
  file,
  test,
});
export const NO_BUILD: Red = {
  job: "linux-checks",
  step: "Run ./.github/actions/setup",
};

const says = (match: string[], body: Json): GhReply => ({
  match,
  stdout: `${JSON.stringify(body)}\n`,
});

const attemptOf = ({ attempt = 1 }: MadeRun) => attempt;

/** The run as the forge lists it. */
export function listed(run: MadeRun): Run {
  const { id, sha, red, going, dropped, title } = run;
  const at = run.at ?? new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString();
  const how = red === undefined ? "success" : "failure";
  return {
    id,
    head_sha: sha,
    status: going === true ? "in_progress" : "completed",
    conclusion: going === true ? null : dropped === true ? "cancelled" : how,
    run_attempt: attemptOf(run),
    html_url: `https://${HOST}/${REPOSITORY}/actions/runs/${id}`,
    created_at: at,
    updated_at: at,
    ...(title !== undefined && { display_title: title }),
  };
}

const GREEN_JOBS = ["test", "test-windows", "test-browser"];

/** The jobs of a run, with what each failed one left behind. */
function insideOf(run: MadeRun): GhReply[] {
  const { id, red = [] } = run;
  const failed = [...new Set(red.map(({ job }) => job))];
  const jobs = [
    ...GREEN_JOBS.map((name) => ({ name, conclusion: "success" })),
    ...failed.map((name) => ({ name, conclusion: "failure" })),
  ].map((job, i) => ({
    ...job,
    id: id * 100 + i,
    steps: red.flatMap((one) =>
      one.job === job.name
        ? [
            {
              name: "step" in one ? one.step : "Unit tests",
              conclusion: "failure",
            },
          ]
        : [],
    ),
  }));
  const parts = new Map<string, { file: string; test: string }[]>();
  for (const one of red)
    if ("part" in one)
      parts.set(one.part, [...(parts.get(one.part) ?? []), one]);
  return [
    says(["api", jobsPath(REPOSITORY, id, attemptOf(run))], { jobs }),
    ...jobs.map((job) => ({
      match: logCall(HOST, REPOSITORY, job.id),
      stdout: `${job.name}\tstep\t2026-01-01T00:00:00.0000000Z it went wrong\n`,
    })),
    ...[...parts].map(([part, tests]) => ({
      match: reportCall(id, part),
      download: {
        name: "vitest-report.json",
        text: JSON.stringify({
          testResults: tests.map(({ file, test }) => ({
            name: `D:\\a\\repo\\repo\\${file.replaceAll("/", "\\")}`,
            status: "failed",
            assertionResults: [
              {
                status: "failed",
                fullName: test,
                failureMessages: ["expected 1 to be 2"],
              },
            ],
          })),
        }),
      },
    })),
  ];
}

const listAt = (path: string, runs: readonly MadeRun[]): GhReply =>
  says(["api", path], {
    workflow_runs: runs.map(listed).map((run) => ({ ...run })),
  });

/** The forge: the runs of main, those of `suspects.yml`, and those asked for on a commit. */
export function forge(world: {
  main?: MadeRun[];
  suspects?: { run: MadeRun; ended: Record<string, "success" | "failure"> }[];
  asked?: { commit: string; runs: MadeRun[] };
}): GhReply[] {
  const { main = [], suspects = [], asked } = world;
  const runs = [...main, ...(asked?.runs ?? [])];
  return [
    listAt(mainRunsPath, main),
    listAt(
      suspectRunsPath,
      suspects.map(({ run }) => run),
    ),
    ...(asked === undefined
      ? []
      : [listAt(askedRunsPath(asked.commit), asked.runs)]),
    ...suspects.map(({ run, ended }) =>
      says(["api", jobsPath(REPOSITORY, run.id, 1)], {
        jobs: Object.entries(ended).map(([sha, conclusion], id) => ({
          id,
          name: `suspect (${sha})`,
          conclusion,
        })),
      }),
    ),
    ...runs.flatMap((run) => [
      says(["api", runPath(run.id)], { ...listed(run) }),
      { match: rerunCall(HOST, REPOSITORY, run.id) },
      ...insideOf(run),
    ]),
    { match: ["workflow", "run"] },
  ];
}
