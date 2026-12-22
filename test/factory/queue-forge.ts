/**
 * The forge as the fake `gh` plays it for the tests of `factory/land/queue.mjs`: one reply per
 * GraphQL call of the script, matched by the call's own query.
 */
import { fileURLToPath } from "node:url";
import { ADD, CHECKS, READ } from "../../factory/land/queue.mjs";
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

/** The pull request as the read answers it: open, not in the queue, with no events. */
export function pull(
  is: {
    state?: "OPEN" | "MERGED" | "CLOSED";
    queued?: boolean;
    queue?: boolean;
    events?: JsonObject[];
  } = {},
): GhReply {
  return answers(READ, {
    resource: {
      id: "PR_7",
      state: is.state ?? "OPEN",
      baseRefName: "main",
      mergeQueue: is.queue === false ? null : { id: "MQ_1" },
      mergeQueueEntry: is.queued === true ? { state: "QUEUED" } : null,
      timelineItems: { nodes: is.events ?? [] },
    },
  });
}

/** The forge takes the pull request into the queue. */
export function adds(): GhReply {
  return answers(ADD, {
    enqueuePullRequest: { mergeQueueEntry: { state: "QUEUED" } },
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
  ]);
  return gh.calls().map((c) => names.get(c.args[3] ?? "") ?? "unknown");
}
