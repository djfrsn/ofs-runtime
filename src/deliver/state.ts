/**
 * What a task's log says about its delivery: the pull request it delivered, and whether a
 * delivery started and never ended (the crash rule of docs/delivery.md).
 *
 * Read from the log, never from a table row: there is no cache column for a delivery
 * (decision 295), so nothing can say a task has a pull request that its events do not.
 */
import type { OfsEvent } from "../exec/events.js";
import type { TaskArtifact } from "./artifact-types.js";
import type { TaskOnto, TaskStack } from "./stack-types.js";
import type { SyncTime } from "./sync-types.js";
import type { NothingDelivered, TaskDelivery } from "./types.js";

/** The event types this module reads. */
export const DELIVER_LOG_TYPES = [
  // The task a task is on top of is recorded with `task.created`, so one read of the log by type
  // answers everything a reader shows about a delivery (docs/delivery.md).
  "task.created",
  // What came of the choice of its branch (`taskTarget`).
  "branch.chosen",
  // The newest name of the task, for the same read.
  "task.renamed",
  "deliver.started",
  "deliver.pushed",
  "deliver.pull_request",
  "deliver.failed",
  "deliver.nothing",
  "deliver.stack_linked",
  "deliver.stack_skipped",
  "deliver.stack_failed",
  "deliver.artifact_published",
  "deliver.artifact_skipped",
] as const;

/**
 * The ticket key of the task, from `task.created`: the key a person gave with `ofs run --ticket`
 * or the MCP tool `start_task`. It is checked against the pattern before the task exists, so a
 * log holds no key that does not fit; it is checked again where it is used.
 */
export function taskTicket(events: readonly OfsEvent[]): string | undefined {
  for (const event of events)
    if (event.type === "task.created") return event.payload.ticket;
  return undefined;
}

/** What people call a task beside its id: its ticket key and its friendly name, when it has them. */
export interface TaskLabels {
  ticket?: string;
  name?: string;
  /** The name was made from the request at the start: it stands in until the task has a title. */
  standIn?: true;
}

/** The event types `taskLabels` reads. */
export const LABEL_LOG_TYPES = ["task.created", "task.renamed"] as const;

/**
 * The ticket key and the name of the task: both from `task.created` (`ofs run --ticket`,
 * `--name`), the name from the last `task.renamed` (`ofs rename`) when there is one.
 */
export function taskLabels(events: readonly OfsEvent[]): TaskLabels {
  const out: TaskLabels = {};
  const created = events.find((event) => event.type === "task.created");
  if (created?.type !== "task.created") return out;
  const { ticket } = created.payload;
  const renamed = events.findLast((event) => event.type === "task.renamed");
  const { name } = (renamed ?? created).payload;
  if (ticket !== undefined) out.ticket = ticket;
  if (name !== undefined) out.name = name;
  if (renamed === undefined && created.payload.nameFrom === "derived")
    out.standIn = true;
  return out;
}

/** The labels alone of a record that holds more, for one that is made from it. */
export function labelsOf({ ticket, name, standIn }: TaskLabels): TaskLabels {
  return {
    ...(ticket !== undefined && { ticket }),
    ...(name !== undefined && { name }),
    ...(standIn !== undefined && { standIn }),
  };
}

/**
 * The task this task was started on top of, from its `task.created`: the parent's task id and
 * the branch the parent's own log records. Undefined for a task that stands on its own.
 */
export function taskOnto(events: readonly OfsEvent[]): TaskOnto | undefined {
  for (const event of events)
    if (event.type === "task.created") return event.payload.onto;
  return undefined;
}

/** The events `taskTarget` reads. */
export const TARGET_LOG_TYPES = ["task.created", "branch.chosen"] as const;

/**
 * The branch the task lands on, and starts from unless `taskStart` names another: the one chosen for it (`branch.chosen`), else the
 * one of its `task.created`. Undefined for a task on the default branch, and for one from before it
 * was recorded: its delivery then finds the base.
 */
export function taskTarget(events: readonly OfsEvent[]): string | undefined {
  let target: string | undefined;
  for (const event of events) {
    if (event.type === "task.created") target = event.payload.targetBranch;
    if (event.type === "branch.chosen" && event.payload.use !== "default")
      target = event.payload.branch;
  }
  return target;
}

/** The branch the task starts from: the one of its `task.created` where it lands on another, else that. */
export function taskStart(events: readonly OfsEvent[]): string | undefined {
  const created = events.find((event) => event.type === "task.created");
  return created?.type === "task.created"
    ? (created.payload.startBranch ?? taskTarget(events))
    : undefined;
}

/**
 * The stack this task's pull request is in, from the last stack event of its log: a
 * `deliver.stack_linked` says it is in one, and a later `deliver.stack_skipped` or
 * `deliver.stack_failed` says the newest delivery made none.
 */
export function taskStack(events: readonly OfsEvent[]): TaskStack | undefined {
  let found: TaskStack | undefined;
  for (const event of events) {
    if (
      event.type === "deliver.stack_skipped" ||
      event.type === "deliver.stack_failed"
    )
      found = undefined;
    else if (event.type === "deliver.stack_linked") {
      const p = event.payload;
      found = { urls: p.urls, result: p.result, at: event.time };
      if (p.stack !== undefined) found.stack = p.stack;
    }
  }
  return found;
}

/**
 * The pull request artifacts of the task's **last** delivery, in the order that delivery recorded
 * them: what was published and what was not. A new delivery publishes the same names again, so
 * only the newest round says what is on the pull request now (docs/delivery.md).
 */
export function taskArtifacts(events: readonly OfsEvent[]): TaskArtifact[] {
  let found: TaskArtifact[] = [];
  for (const event of events) {
    // Every delivery starts a new round: the one before it said what an older commit held.
    if (event.type === "deliver.started") found = [];
    else if (event.type === "deliver.artifact_published") {
      const p = event.payload;
      found.push({
        name: p.name,
        kind: p.kind,
        type: p.type,
        bytes: p.bytes,
        result: p.result,
      });
    } else if (event.type === "deliver.artifact_skipped") {
      const p = event.payload;
      found.push({
        name: p.name,
        kind: p.kind,
        type: p.type,
        bytes: p.bytes,
        cause: p.cause,
        reason: p.reason,
      });
    }
  }
  return found;
}

/** The pull request the task delivered, from the last `deliver.pull_request` of its log. */
export function taskDelivery(
  events: readonly OfsEvent[],
): TaskDelivery | undefined {
  let found: TaskDelivery | undefined;
  for (const event of events) {
    if (event.type !== "deliver.pull_request") continue;
    const p = event.payload;
    found = {
      url: p.url,
      number: p.number,
      base: p.base,
      head: p.head,
      commit: p.commit,
      draft: p.draft,
      action: p.action,
      at: event.time,
    };
  }
  return found;
}

/**
 * That the task's last delivery found nothing to deliver. Undefined for a task that ever delivered
 * a pull request: that one is what a reader is shown.
 */
export function taskNothing(
  events: readonly OfsEvent[],
): NothingDelivered | undefined {
  let found: NothingDelivered | undefined;
  for (const event of events) {
    if (event.type === "deliver.pull_request") return undefined;
    if (event.type === "deliver.nothing") {
      const { base, commit } = event.payload;
      found = { base, commit, at: event.time };
    }
  }
  return found;
}

/** How a completed task that had nothing to deliver ended, in words. */
export function nothingText({
  base,
  commit,
}: Pick<NothingDelivered, "base" | "commit">): string {
  return `nothing to change; the work is on ${base} as ${commit.slice(0, 12)}`;
}

/**
 * Whether the log holds a delivery that started and has no end: the process died between the
 * `deliver.started` and the events of the step. The next process delivers again, because the
 * push and the "find, then create or edit" are safe to repeat.
 */
export function deliveryStartedWithoutEnd(
  events: readonly OfsEvent[],
): boolean {
  let open = false;
  for (const event of events) {
    if (event.type === "deliver.started") open = true;
    else if (
      event.type === "deliver.pushed" ||
      event.type === "deliver.pull_request" ||
      event.type === "deliver.failed" ||
      event.type === "deliver.nothing"
    )
      open = false;
  }
  return open;
}

/**
 * The target the task's change is measured from since its last target sync that fetched one
 * (`deliver.synced`, `x-ofs.deliver.sync`): the diff a reviewer reads, the risk rules and
 * `OFS_TASK_BASE` take the merge base of it and the task's head (`ownChangeBase` in
 * `src/exec/task-base.ts`). A conflict counts too: the target is fetched, and the implementer is
 * asked to merge that very commit. Undefined for a task that never synced. Here, with the other
 * readers of a delivery, because a read command loads this module already.
 */
export function syncedTarget(events: readonly OfsEvent[]): string | undefined {
  let target: string | undefined;
  for (const e of events)
    if (e.type === "deliver.synced" && e.payload.target !== undefined)
      target = e.payload.target;
  return target;
}

/**
 * The target the last published commit was synced with: `syncedTarget` of the log up to the last
 * `deliver.pull_request`. A later delivery that synced with another target and then went to
 * rework, or failed, published nothing, so its target is not the published commit's.
 */
export function publishedTarget(
  events: readonly OfsEvent[],
): string | undefined {
  const published = events.findLastIndex(
    (e) => e.type === "deliver.pull_request",
  );
  return syncedTarget(events.slice(0, published + 1));
}

/** Every target sync of the log, in log order, for `ofs show <task> --times`. */
export function taskSyncTimes(events: readonly OfsEvent[]): SyncTime[] {
  return events.flatMap((e) =>
    e.type === "deliver.synced"
      ? [
          {
            eventId: e.id,
            stage: e.stage ?? "?",
            visit: e.payload.visit,
            attempt: e.payload.attempt,
            outcome: e.payload.outcome,
            base: e.payload.base,
            target: e.payload.target,
            merged: e.payload.merged,
            fetchMs: e.payload.fetchMs,
            durationMs: e.payload.durationMs,
          },
        ]
      : [],
  );
}
