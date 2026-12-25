/**
 * What a task's log says of the pull requests it delivered, folded event by event, and the forge's
 * reading of one held against it. Both the page of a task (`pull-requests.ts`) and the lists that
 * name a pull request (`named-pulls.ts`) read it here, so the two say the same.
 */
import type { NumbersEvent } from "../../../numbers/index.js";
import { fieldsOf, finiteOf, textOf } from "../../../numbers/payload.js";
import type { ForgeReading } from "../pull-forge.js";
import type { PullReadingView } from "./pull-requests-types.js";

export const PULL_EVENT_TYPES: string[] = [
  "deliver.pushed",
  "deliver.pull_request",
  "output.accepted",
  "task.intervened",
];

type PullEvent = Pick<NumbersEvent, "type" | "payload" | "time">;

/** A pull request as the delivery that opened or updated it recorded it. */
interface DeliveredPull {
  url: string;
  number: number;
  draft: boolean;
  /** The task's branch, and the one it is to go into. */
  head?: string;
  base?: string;
  at: string;
}

/** What the task's log says of its pull requests. */
export interface LoggedPulls {
  /** By address; the one the task delivered to last is last. */
  pulls: Map<string, number>;
  /** The commits it pushed, oldest first. */
  commits: string[];
  /** When it pushed last, in ms. */
  pushedAt?: number;
  /** A stage said that the change landed, and nothing was pushed since. */
  landed?: { commit?: string };
  /** The runtime found it merged by somebody else, and nothing was pushed since. */
  foundMerged?: true;
  /** What the newest delivery said of the last of them. */
  last?: DeliveredPull;
}

export const emptyPulls = (): LoggedPulls => ({
  pulls: new Map(),
  commits: [],
});

/** A merge that was only told may be a pull request that was queued: it is merged when it is seen so. */
const isFoundMerged = (payload: ReturnType<typeof fieldsOf>): boolean =>
  payload["kind"] === "merge" && payload["noticed"] !== undefined;

/** One event of the log. A landing is an accepted result of `merged`, as the numbers read it. */
export function foldPulls(log: LoggedPulls, event: PullEvent): void {
  const payload = fieldsOf(event.payload);
  if (event.type === "output.accepted") {
    const outputs = fieldsOf(payload["outputs"]);
    if (outputs["result"] !== "merged") return;
    const commit = textOf(outputs["commit"]) ?? "";
    log.landed = commit === "" ? {} : { commit };
    return;
  }
  if (event.type === "task.intervened") {
    if (isFoundMerged(payload)) log.foundMerged = true;
    return;
  }
  if (event.type === "deliver.pushed") {
    const commit = textOf(payload["commit"]);
    if (commit === undefined) return;
    log.commits.push(commit);
    log.pushedAt = Date.parse(event.time) || 0;
    delete log.landed;
    delete log.foundMerged;
    return;
  }
  const url = textOf(payload["url"]);
  const number = finiteOf(payload["number"]);
  if (event.type !== "deliver.pull_request") return;
  if (url === undefined || number === undefined) return;
  log.pulls.delete(url);
  log.pulls.set(url, number);
  log.last = { url, number, draft: payload["draft"] === true, at: event.time };
  const head = textOf(payload["head"]);
  const base = textOf(payload["base"]);
  if (head !== undefined) log.last.head = head;
  if (base !== undefined) log.last.base = base;
}

/**
 * The forge's reading held against the commits the task pushed, and the one it `landed` as: a
 * direct landing moves the pull request's branch to that one, so it has a run of the pull
 * request's checks too, skipped as a rule. Where the commit has others, those say how it stands.
 */
export function heldAgainst(
  { head, unreadGoing: _, landedChecks, ...reading }: ForgeReading,
  commits: readonly string[],
  landed: string | undefined,
): PullReadingView {
  const pushed = commits.at(-1);
  // The forge itself knows a newer commit than the one its checks are of.
  if (head !== reading.commit)
    return {
      ...reading,
      standing: "behind",
      pushed: head,
      checks: [],
      unread: 0,
    };
  if (reading.commit === landed)
    return {
      ...reading,
      standing: "current",
      checks: landedChecks.length > 0 ? landedChecks : reading.checks,
    };
  if (pushed === undefined || pushed === reading.commit)
    return { ...reading, standing: "current" };
  return commits.includes(reading.commit)
    ? { ...reading, standing: "behind", pushed, checks: [], unread: 0 }
    : { ...reading, standing: "other", pushed };
}
