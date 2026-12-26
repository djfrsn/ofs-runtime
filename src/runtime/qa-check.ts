/**
 * `ofs qa check`: starts the task of an agent that tries to break the change of a finished task
 * after it was merged (docs/review.md, "An agent that checks after the merge"). The checked task
 * does not change; what the agent finds is written into its log by the stage (`src/exec/qa-stage.ts`).
 * A person, an agent and the automation with `x-ofs.poll.landed` all start one here.
 */
import { taskLabels } from "../deliver/state.js";
import type { TaskTrigger } from "../exec/event-payloads.js";
import { type IntervenedBy, newEvent } from "../exec/events.js";
import type { StartAt } from "../exec/branch-choice-types.js";
import { rootRunId } from "../exec/ids.js";
import { InterventionError } from "../exec/interventions.js";
import { everLanded } from "../exec/landed.js";
import { QaError } from "../exec/qa-ask.js";
import { checkRequest } from "../exec/qa-prompts.js";
import { assertCheckable } from "../exec/qa-write.js";
import {
  type Store,
  type TaskRecord,
  TERMINAL_STATUSES,
} from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import { git } from "../registry/git.js";
import { readReviewContext } from "../review/evidence.js";
import { startTask, type StartOptions } from "./api.js";
import { checkedTask, howToRecord } from "./landed-task.js";
import { type TaskSummary, taskSummary } from "./records.js";
import { commitOf } from "./resolve.js";
import type { Runtime } from "./runtime.js";

export interface CheckAsk {
  who: IntervenedBy;
  /** The factory the task is looked for in, when it is not named by its id. */
  within?: RegisteredFactory | undefined;
  /** The commit to check, for a landing whose log names none, or another one than it names. */
  commit?: string | undefined;
  /** For the automation that starts it. */
  trigger?: TaskTrigger;
  /** Called in the transaction that creates the QA task, before what is asked of it is written. */
  onCreated?: (taskId: string) => void;
  /** The commit a branch factory was read at by whoever starts it. */
  at?: BranchCommit | undefined;
}

/** The QA task that was queued, and what it checks. */
export interface StartedCheck {
  task: TaskSummary;
  checks: TaskSummary;
  commit: string;
  before: string;
  /** The round that landed the commit, when it is not the task's present one. */
  round?: number | undefined;
}

/** Whether the task is one that checks another. */
const isQaTask = (store: Store, taskId: string): boolean =>
  store.eventsOf(taskId, ["qa.asked"]).length > 0;

/** Throws while a QA task of the same task has not ended: one check of a change at a time. */
function refuseSecond(store: Store, task: string): void {
  for (const { taskId, payload } of store.factoryEventsOf(["qa.asked"])) {
    if (payload.task !== task) continue;
    const status = store.getTask(taskId)?.status;
    if (status !== undefined && !TERMINAL_STATUSES.includes(status))
      throw new QaError(
        `task ${task} is being checked already, by task ${taskId} (${status})`,
      );
  }
}

/** The commit to check: the one named, else the newest of the task's last landing in the log. */
function landedCommit(
  store: Store,
  task: TaskRecord,
  named: string | undefined,
): Pick<StartedCheck, "commit" | "round"> {
  if (isQaTask(store, task.id))
    throw new QaError(
      `task ${task.id} is itself a check of a merged change, so there is no change of it to check`,
    );
  assertCheckable(store, task);
  const landed = everLanded(store, task);
  if (landed === undefined)
    throw new QaError(
      `task ${task.id} landed nothing as far as its log says, so there is nothing to check; ${howToRecord(task.id)}`,
    );
  const commit = named ?? landed.commits[0];
  if (commit === undefined)
    throw new QaError(
      `the log of task ${task.id} says that its change was merged, and not with which commit: name it with ofs qa check ${task.id} --commit <sha>`,
    );
  return named === undefined ? { commit, round: landed.round } : { commit };
}

/** Where the check starts, and the commit before it: the first parent of the landed one. */
async function commitsOf(
  runtime: Runtime,
  { store, task }: { store: Store; task: TaskRecord },
  named: string | undefined,
): Promise<{ startAt: StartAt } & Pick<StartedCheck, "before" | "round">> {
  const { commit: landed, round } = landedCommit(store, task, named);
  const { commit, repo, dir } = await commitOf(
    runtime,
    store,
    task.id,
    landed,
    "A check needs the merged code",
  ).catch((error: unknown) => {
    if (!(error instanceof InterventionError)) throw error;
    // Often merged on the forge, and not fetched since.
    throw new QaError(
      `${error.message}. A commit made on the forge is there after a git fetch`,
    );
  });
  const parent = await git(dir, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${commit}^1`,
  ]);
  const before = parent.stdout.trim();
  if (parent.code !== 0 || before === "")
    throw new QaError(
      `commit ${commit} has no commit before it in ${dir}, so nothing can be compared with it`,
    );
  return { startAt: { repository: repo, commit }, before, round };
}

/**
 * Queues the QA task for the task `named` names (`checkedTask`), as `ofs run --detach` queues one.
 * Refused, and nothing starts, for a task that has not finished, landed nothing or checks another
 * itself, while a check of it is running, and in a factory without the stage.
 */
export async function startCheck(
  runtime: Runtime,
  named: string,
  { who, within, commit, trigger, onCreated, at }: CheckAsk,
): Promise<StartedCheck> {
  const { entry, store, task } = checkedTask(runtime, named, within);
  const { startAt, before, round } = await commitsOf(
    runtime,
    { store, task },
    commit,
  );
  refuseSecond(store, task.id);
  const events = store.events(task.id);
  const context = readReviewContext(events, task.request);
  const asked = { task: task.id, commit: startAt.commit, before };
  // Of the criteria only the texts: who approved or changed them, and with what words, is left out.
  const request = checkRequest(
    asked,
    task.request,
    context.criteriaSource === "request" ? [] : context.criteria,
  );
  const options: StartOptions = {
    request,
    item: { title: `Check: ${taskLabels(events).name ?? task.id}`, request },
    chosen: { entry, at },
    detach: true,
    purpose: "check",
    startAt,
    onCreated: (taskId) => {
      onCreated?.(taskId);
      refuseSecond(store, task.id);
      store.append(taskId, [newEvent("qa.asked", { ...asked, ...who })], {
        runId: rootRunId(taskId),
      });
    },
  };
  if (who.actor !== undefined) options.actor = who.actor;
  if (trigger !== undefined) options.trigger = trigger;
  const started = await startTask(runtime, options);
  return {
    task: started.task,
    checks: taskSummary(entry, task, store),
    commit: startAt.commit,
    before,
    round,
  };
}
