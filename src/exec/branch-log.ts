/**
 * What a task's log says of the branch it starts from: the choice a model was asked for
 * (`ofs run --branch auto`, docs/delivery.md), and what its workspace is prepared with.
 */
import {
  taskOnto,
  TARGET_LOG_TYPES,
  taskStart,
  taskTarget,
} from "../deliver/state.js";
import type { EventOf, OfsEvent } from "./events.js";
import type { BranchChoiceView } from "./branch-choice-types.js";
import { workEvents } from "./rounds.js";
import type { Store } from "./store.js";
import { taskCreatedBranch } from "./task-branch.js";
import type { WorkspaceRequest } from "./workspace.js";

/** The choice of the task's branch among `events`; undefined for a task that asked for none. */
function branchChoiceOf(
  events: readonly OfsEvent[],
): BranchChoiceView | undefined {
  let choice: BranchChoiceView | undefined;
  for (const event of events) {
    if (event.type === "task.created" && event.payload.chooseBranch === true)
      choice = { use: "pending" };
    if (event.type === "branch.chosen") choice = event.payload;
  }
  return choice;
}

/** The branches the task starts from and lands on, and what a model chose, as a record has them. */
export function branchFields(events: readonly OfsEvent[]) {
  const targetBranch = taskTarget(events);
  const startBranch = taskStart(events);
  const branchChoice = branchChoiceOf(events);
  return {
    ...(targetBranch !== undefined && { targetBranch }),
    ...(startBranch !== undefined &&
      startBranch !== targetBranch && { startBranch }),
    ...(branchChoice !== undefined && { branchChoice }),
  };
}

/** Whether the task's branch is still to be chosen: asked for, not done, and no work begun. */
export function owesBranch(store: Store, taskId: string): boolean {
  const events = store.eventsOf(taskId, [
    ...TARGET_LOG_TYPES,
    "workspace.prepared",
  ]);
  return (
    branchChoiceOf(events)?.use === "pending" &&
    !events.some(({ type }) => type === "workspace.prepared")
  );
}

/**
 * What the task's workspace is prepared from: the task it is on top of, whose branch it starts at
 * (docs/delivery.md), else the branch it starts from, and the name of its own branch, decided when
 * it was created. A task created before that was recorded has no name there and is prepared on
 * `ofs/<task id>` (decision 404).
 */
export function startsFrom(
  store: Store,
  taskId: string,
): Pick<WorkspaceRequest, "onto" | "branch" | "startAt" | "startBranch"> {
  const events = workEvents(store, taskId, TARGET_LOG_TYPES);
  const created = events.find(
    (event): event is EventOf<"task.created"> => event.type === "task.created",
  );
  const startAt = created?.payload.startAt;
  const branch = taskCreatedBranch(events);
  const startBranch = taskStart(events);
  const onto = taskOnto(events);
  return {
    ...(onto !== undefined && { onto }),
    ...(branch !== undefined && { branch }),
    ...(startAt !== undefined && { startAt }),
    ...(startBranch !== undefined && { startBranch }),
  };
}

/** What was chosen, and why, in one line; `cancelled` is of the task, which then begins no more. */
export function branchChoiceText(
  choice: BranchChoiceView,
  cancelled = false,
): string {
  switch (choice.use) {
    case "pending":
      return cancelled
        ? "none; the task was cancelled before a model chose it"
        : "not yet; a model chooses it when the task begins";
    case "existing":
      return `${choice.branch}, which was there: ${choice.why}`;
    case "new": {
      const at = choice.commits.map(({ commit }) => commit.slice(0, 12));
      return `${choice.branch}, made from ${choice.from} at ${at.join(", ")}: ${choice.why}`;
    }
    case "default":
      return choice.problem === undefined
        ? `the factory's: ${choice.why ?? ""}`
        : `the factory's, because no choice could be used: ${choice.problem}`;
  }
}

/** The lines of `ofs log`. */
export function describeBranchEvent(e: OfsEvent): string | undefined {
  if (e.type === "branch.making")
    return `making the branch ${e.payload.branch} from ${e.payload.from}`;
  return e.type === "branch.chosen"
    ? `branch chosen: ${branchChoiceText(e.payload)}`
    : undefined;
}
