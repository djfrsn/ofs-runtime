/**
 * The forge as the fake `gh` plays it for the tests of the watch (`factory/poll/main.mjs`) and of
 * the mending (`factory/land/mend.mjs`): the rules of the target branch, how the required check
 * stands on a commit, and the workflow runs behind it.
 */
import { jobsPath, rerunCall, runsPath } from "../../factory/land/queue.mjs";
import {
  COMMIT,
  HOST,
  LINE,
  REPOSITORY,
  rulesPath,
} from "../../factory/poll/main.mjs";
import type { Json } from "../../src/model/types.js";
import type { GhReply } from "../helpers/fake-gh.js";

/** The one check the rules of the target branch require, unless a test says others. */
export const CHECK_NAME = "test";
/** The workflow run every check of these tests belongs to. */
const RUN = 41;

const says = (match: string[], body: Json): GhReply => ({
  match,
  stdout: `${JSON.stringify(body)}\n`,
});

/** The rules of `main`: the checks they require. */
export function requires(names: string[] = [CHECK_NAME]): GhReply {
  return says(
    ["api", rulesPath("main")],
    [
      { type: "deletion" },
      {
        type: "required_status_checks",
        parameters: {
          required_status_checks: names.map((context) => ({ context })),
        },
      },
    ],
  );
}

/** One report of a check on a commit; left out: `test`, passed, its run ended. */
export interface Reported {
  name?: string;
  how?: "SUCCESS" | "FAILURE" | "SKIPPED" | "CANCELLED";
  /** What started its workflow run; left out: a push. */
  event?: string;
  /** The check itself has not ended. */
  running?: boolean;
  /** The check has ended and its workflow run has not. */
  runGoesOn?: boolean;
  /** Its workflow run, when it is not the one every other check belongs to. */
  run?: number;
  startedAt?: string;
  completedAt?: string;
}

/** What the forge says of one commit and of the checks that reported on it. */
const commitOf = (oid: string, checks: Reported[]) => ({
  oid,
  messageHeadline: "Change the greeting",
  statusCheckRollup: {
    contexts: {
      nodes: checks.map((check) => ({
        __typename: "CheckRun",
        name: check.name ?? CHECK_NAME,
        status: check.running === true ? "IN_PROGRESS" : "COMPLETED",
        conclusion: check.running === true ? null : (check.how ?? "SUCCESS"),
        startedAt: check.startedAt ?? "2026-01-01T00:00:00Z",
        completedAt:
          check.running === true
            ? null
            : (check.completedAt ?? "2026-01-01T00:10:00Z"),
        detailsUrl: `https://${HOST}/${REPOSITORY}/actions/runs/${RUN}`,
        checkSuite: {
          status: check.runGoesOn === true ? "IN_PROGRESS" : "COMPLETED",
          workflowRun: {
            databaseId: check.run ?? RUN,
            event: check.event ?? "push",
          },
        },
      })),
    },
  },
});

/** The answer to `query` about the commit at `at`. */
function answers(query: string, at: string, object: Json): GhReply {
  const [owner, name] = REPOSITORY.split("/");
  return says(
    [
      "api",
      "graphql",
      "-f",
      `query=${query}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
      "-f",
      `at=${at}`,
    ],
    { data: { repository: { object } } },
  );
}

/** The commit at `at` (a ref or an id) with the checks that reported on it. */
export const commitAt = (at: string, checks: Reported[]): GhReply =>
  answers(COMMIT, at, commitOf(at, checks));

/** One commit of `main`; left out: made at the hour, before any check of these tests ended. */
export interface Landed {
  oid: string;
  checks: Reported[];
  committedDate?: string;
  /** Left out: the next one of the list. */
  parent?: string;
}

/** The commits of `main` as the watch reads them, newest first. */
export const mainIs = (commits: Landed[]): GhReply =>
  answers(LINE, "refs/heads/main", {
    history: {
      nodes: commits.map(({ oid, checks, committedDate, parent }, i) => ({
        ...commitOf(oid, checks),
        committedDate: committedDate ?? "2026-01-01T00:00:00Z",
        parents: {
          nodes: [{ oid: parent ?? commits[i + 1]?.oid ?? "0".repeat(40) }],
        },
      })),
    },
  });

/** The workflow run of `commit` at this attempt, ended as `conclusion` (left out: running). */
export function runOf(
  commit: string,
  attempt: number,
  conclusion?: "success" | "failure",
): GhReply {
  return says(["api", runsPath(REPOSITORY, commit)], {
    workflow_runs: [
      {
        id: RUN,
        run_attempt: attempt,
        status: conclusion === undefined ? "in_progress" : "completed",
        conclusion: conclusion ?? null,
      },
    ],
  });
}

/** One job of an attempt; left out: it has ended as passed, between the times of its attempt. */
export interface Job {
  name: string;
  how?: "success" | "failure" | "running";
  started_at?: string;
  completed_at?: string;
}

/** The jobs of one attempt of the run. The second one starts after the first has ended. */
export function jobsAre(attempt: number, jobs: Job[]): GhReply {
  const [from, to] = attempt === 1 ? ["00", "05"] : ["06", "10"];
  return says(["api", jobsPath(REPOSITORY, RUN, attempt)], {
    jobs: jobs.map(({ name, how = "success", ...times }) => ({
      name,
      status: how === "running" ? "in_progress" : "completed",
      conclusion: how === "running" ? null : how,
      started_at: `2026-01-01T00:${from}:00Z`,
      completed_at: how === "running" ? null : `2026-01-01T00:${to}:00Z`,
      ...times,
      steps:
        how === "failure"
          ? [
              { name: "Install", conclusion: "success" },
              { name: "Tests", conclusion: "failure" },
            ]
          : [],
    })),
  });
}

/** The jobs of one attempt: `linux-tests` failed in its step `Tests`, another passed. */
export const jobsOf = (attempt: number): GhReply =>
  jobsAre(attempt, [{ name: "lint" }, { name: "linux-tests", how: "failure" }]);

/** The forge takes the request to run the failed jobs again. */
export const RERUNS: GhReply = {
  match: rerunCall(HOST, REPOSITORY, RUN),
};

/** What the forge says of a red commit whose failed jobs were run again and failed again. */
export function redAgain(commit: string): GhReply[] {
  return [
    requires(),
    commitAt(commit, [{ how: "FAILURE" }]),
    runOf(commit, 2, "failure"),
    jobsOf(1),
    jobsOf(2),
  ];
}
