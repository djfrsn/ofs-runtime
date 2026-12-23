/**
 * The forge as the fake `gh` plays it for the tests of `factory/land/queue.mjs`: one reply per
 * GraphQL call of the script, matched by the call's own query.
 */
import { fileURLToPath } from "node:url";
import { ADD, CHECKS, MERGE, READ } from "../../factory/land/queue.mjs";
import type { JsonObject } from "../../src/model/types.js";
import type { FakeGh, GhReply } from "../helpers/fake-gh.js";

export const QUEUE_SCRIPT = fileURLToPath(
  new URL("../../factory/land/queue.mjs", import.meta.url),
);
export const PR_URL = "https://github.com/example/demo-app/pull/7";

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
  queued?: boolean;
  queue?: boolean;
  events?: JsonObject[];
  mergeable?: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  /** The checks of its newest commit, and the names of the ones that failed. */
  checks?: "SUCCESS" | "PENDING" | "FAILURE";
  failing?: string[];
  /** Its newest commit is a merge (of the target, by a delivery that took it in). */
  merge?: boolean;
  /** The head of the target branch, and the commit the pull request merged as. */
  base?: string;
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
      mergeable: is.mergeable ?? "MERGEABLE",
      baseRefName: "main",
      baseRefOid: is.base ?? "b".repeat(40),
      mergeCommit: is.commit === undefined ? null : { oid: is.commit },
      mergeQueue: is.queue === false ? null : { id: "MQ_1" },
      mergeQueueEntry: is.queued === true ? { state: "QUEUED" } : null,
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

/** The forge takes the pull request into the queue. */
export function adds(): GhReply {
  return answers(ADD, {
    enqueuePullRequest: { mergeQueueEntry: { state: "QUEUED" } },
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

/** What the script asked the forge for, in order. */
export function callsOf(gh: FakeGh): string[] {
  const names = new Map([
    [`query=${READ}`, "read"],
    [`query=${ADD}`, "add"],
    [`query=${CHECKS}`, "checks"],
    [`query=${MERGE}`, "merge"],
  ]);
  return gh.calls().map((c) => names.get(c.args[3] ?? "") ?? "unknown");
}
