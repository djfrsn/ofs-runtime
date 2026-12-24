/**
 * The forge as the fake `gh` plays it for the tests of `factory/land/queue.mjs`: one reply per
 * GraphQL call of the script, matched by the call's own query.
 */
import { fileURLToPath } from "node:url";
import {
  ADD,
  CHECKS,
  DRAFTED,
  jobsPath,
  MERGE,
  READ,
  readyCall,
  rerunCall,
  runsPath,
} from "../../factory/land/queue.mjs";
import type { JsonObject } from "../../src/model/types.js";
import type { FakeGh, GhReply } from "../helpers/fake-gh.js";

export const QUEUE_SCRIPT = fileURLToPath(
  new URL("../../factory/land/queue.mjs", import.meta.url),
);
export const PR_URL = "https://github.com/example/demo-app/pull/7";
const REPO = "example/demo-app";
/** The newest commit of the pull request, unless a test says another. */
const HEAD = "a".repeat(40);

/** The first words of a call with this query. */
const call = (query: string) => ["api", "graphql", "-f", `query=${query}`];

function answers(query: string, data: JsonObject): GhReply {
  return { match: call(query), stdout: `${JSON.stringify({ data })}\n` };
}

/** The pull request was added to the queue at `createdAt`. */
export function added(createdAt: string): JsonObject {
  return { __typename: "AddedToMergeQueueEvent", createdAt };
}

/** The pull request was removed from the queue at `createdAt`. */
export function removed(createdAt: string, reason: string): JsonObject {
  return {
    __typename: "RemovedFromMergeQueueEvent",
    id: "RFMQE_1",
    createdAt,
    reason,
  };
}

/** What a test says of the pull request; everything left out is "open, ready, not in the queue". */
export interface PullIs {
  state?: "OPEN" | "MERGED" | "CLOSED";
  draft?: boolean;
  /** Its entry in the queue. */
  queued?: { position: number; state: string };
  queue?: boolean;
  events?: JsonObject[];
  mergeable?: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  /** The checks of its newest commit, and the names of the ones that failed. */
  checks?: "SUCCESS" | "PENDING" | "FAILURE";
  failing?: string[];
  /** Its newest commit. */
  head?: string;
  /** Its newest commit is a merge (of the target, by a delivery that took it in). */
  merge?: boolean;
  /**
   * The head of the target branch when the pull request's branch was last pushed, and the
   * commit the pull request merged as.
   */
  base?: string;
  /** The head of the target branch now; `base` when the target has not moved since. */
  target?: string;
  commit?: string;
  /** Answer with this once (`GhReply.once`). */
  once?: boolean;
}

/** The pull request as the read answers it: open, mergeable, not in the queue, with no events. */
export function pull(is: PullIs = {}): GhReply {
  const reply = answers(READ, {
    resource: {
      id: "PR_7",
      state: is.state ?? "OPEN",
      isDraft: is.draft ?? false,
      mergeable: is.mergeable ?? "MERGEABLE",
      baseRefName: "main",
      baseRefOid: is.base ?? "b".repeat(40),
      baseRef: { target: { oid: is.target ?? is.base ?? "b".repeat(40) } },
      headRefOid: is.head ?? HEAD,
      mergeCommit: is.commit === undefined ? null : { oid: is.commit },
      mergeQueue: is.queue === false ? null : { id: "MQ_1" },
      mergeQueueEntry: is.queued === undefined ? null : { ...is.queued },
      commits: {
        nodes: [
          {
            commit: {
              parents: { totalCount: is.merge === true ? 2 : 1 },
              statusCheckRollup:
                is.checks === undefined
                  ? null
                  : {
                      state: is.checks,
                      contexts: {
                        nodes: (is.failing ?? []).map((name) => ({
                          __typename: "CheckRun",
                          name,
                          conclusion: "FAILURE",
                        })),
                      },
                    },
            },
          },
        ],
      },
      timelineItems: { nodes: is.events ?? [] },
    },
  });
  return is.once === true ? { ...reply, once: true } : reply;
}

/** Whether somebody turned the pull request into a draft after it was opened. */
export function drafted(byHand: boolean): GhReply {
  const nodes = byHand ? [{ __typename: "ConvertToDraftEvent" }] : [];
  return answers(DRAFTED, { resource: { timelineItems: { nodes } } });
}

/** The forge takes the pull request out of draft. */
export const READIES: GhReply = { match: readyCall(PR_URL) };

/** The forge takes the pull request into the queue, third in line. */
export function adds(): GhReply {
  return answers(ADD, {
    enqueuePullRequest: { mergeQueueEntry: { position: 3, state: "QUEUED" } },
  });
}

/** The forge merges the pull request (LAND_BY=merge). */
export function merges(): GhReply {
  return answers(MERGE, {
    mergePullRequest: { pullRequest: { state: "MERGED" } },
  });
}

/** The checks of the commit a removal names. */
export function checks(nodes: JsonObject[]): GhReply {
  return answers(CHECKS, {
    node: { beforeCommit: { statusCheckRollup: { contexts: { nodes } } } },
  });
}

/** One workflow run of a commit as the forge lists it: its attempt, and how it ended if it has. */
export interface RunIs {
  id: number;
  attempt?: number;
  /** Left out: the run has not ended. */
  conclusion?: "success" | "failure" | "cancelled";
  /** When it ended; left out, long ago. */
  updatedAt?: string;
}

/** The workflow runs of the commit `head`. */
export function runs(list: RunIs[], head: string = HEAD): GhReply {
  const body = {
    workflow_runs: list.map((run) => ({
      id: run.id,
      run_attempt: run.attempt ?? 1,
      status: run.conclusion === undefined ? "in_progress" : "completed",
      conclusion: run.conclusion ?? null,
      updated_at: run.updatedAt ?? "2026-01-01T00:00:00Z",
    })),
  };
  return {
    match: ["api", runsPath(REPO, head)],
    stdout: `${JSON.stringify(body)}\n`,
  };
}

/** The forge runs the failed jobs of the run again. */
export function reruns(run: number): GhReply {
  return { match: rerunCall("github.com", REPO, run) };
}

/** The jobs of one attempt of a run that failed, by name, beside one that passed. */
export function jobs(run: number, attempt: number, failed: string[]): GhReply {
  const body = {
    jobs: [
      { name: "lint", conclusion: "success" },
      ...failed.map((name) => ({ name, conclusion: "failure" })),
    ],
  };
  return {
    match: ["api", jobsPath(REPO, run, attempt)],
    stdout: `${JSON.stringify(body)}\n`,
  };
}

/** What the script asked the forge for, in order. */
export function callsOf(gh: FakeGh): string[] {
  const names = new Map([
    [`query=${READ}`, "read"],
    [`query=${ADD}`, "add"],
    [`query=${CHECKS}`, "checks"],
    [`query=${MERGE}`, "merge"],
    [`query=${DRAFTED}`, "drafted"],
  ]);
  return gh.calls().map(({ args }) => {
    if (args[0] === "pr") return `pr ${args[1]}`;
    if (args[0] === "run") return `rerun ${args[2]}`;
    if (args[1]?.includes("/attempts/")) return "jobs";
    if (args[1]?.includes("/actions/runs?")) return "runs";
    return names.get(args[3] ?? "") ?? "unknown";
  });
}
