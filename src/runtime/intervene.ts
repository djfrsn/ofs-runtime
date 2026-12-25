/**
 * `ofs note`: a person or an agent records what they did to a task from outside the factory, in
 * words or as a take. Neither changes the task, so neither goes through the human channel
 * (`human.ts`): a refusal would leave the act without a record. An agent is recorded as one. A
 * delegate must be a name this machine declares, so that the log names no delegate a person does
 * not have; which gates and factories its rules cover is not looked at.
 */
import { DELEGATE_BY } from "../exec/answerer.js";
import type { Actor } from "../exec/actor.js";
import type { IntervenedBy, TakenWork } from "../exec/events.js";
import { taskWorkspacePath } from "../exec/home.js";
import {
  assertTakeable,
  noteKind,
  writeNote,
  writeTake,
} from "../exec/intervene.js";
import type { Intervention } from "../exec/intervened.js";
import { InterventionError } from "../exec/interventions.js";
import type { Store } from "../exec/store.js";
import { loggedWorktrees, taskWorktrees } from "../registry/task-worktrees.js";
import { commandActor, delegateActor } from "./actor.js";
import { DelegateError, refuseInsideAgentSession } from "./delegate-rule.js";
import { locateTask, taskSummary, type TaskSummary } from "./records.js";
import { commitOf } from "./resolve.js";
import type { Runtime } from "./runtime.js";

/** Who runs the command, as the CLI knows it. */
export interface InterventionActor {
  /** `--as <delegate>`: record it as a delegate this machine declares. */
  delegate?: string;
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive: boolean;
  /** The way in, when it is not the command line. */
  via?: "control-room";
  /** Who it is, when the way in knows; else whoever runs this process. */
  actor?: Actor;
}

/** The task, and the intervention that was recorded. */
export interface RecordedIntervention {
  task: TaskSummary;
  intervention: Intervention;
}

/** Who the event names: the declared delegate, else the person or the agent that runs `ofs`. */
export function madeBy(
  runtime: Runtime,
  { delegate, interactive, via, actor: known }: InterventionActor,
  action: string,
): IntervenedBy {
  if (delegate === undefined) {
    const actor = known ?? commandActor(runtime);
    const by = actor.kind === "person" ? "human" : actor.kind;
    return { by, channel: via ?? "cli", interactive, actor };
  }
  refuseInsideAgentSession(
    runtime,
    delegate,
    action,
    "a worker of a task is nobody's delegate: without --as it is recorded as an agent's",
  );
  if (runtime.config().delegates?.[delegate] === undefined)
    throw new DelegateError(
      `refusing to ${action} as ${delegate}: this machine declares no delegate ${JSON.stringify(delegate)} (declare it under \`delegates\` in config.yaml, see docs/config.md).`,
    );
  return {
    by: DELEGATE_BY,
    delegate,
    channel: via ?? "cli",
    interactive,
    actor: delegateActor(delegate, via),
  };
}

/** The tip of the task's branch, in the one repository where the task has commits of its own. */
function lastCommitOf(
  store: Store,
  taskId: string,
): Pick<TakenWork, "commit" | "repo"> {
  const own = taskWorktrees(
    taskWorkspacePath(store.paths, taskId),
    loggedWorktrees(store, taskId),
  ).flatMap((tree) =>
    tree.headCommit === undefined || tree.headCommit === tree.baseCommit
      ? []
      : [{ commit: tree.headCommit, repo: tree.repository }],
  );
  const [last, ...others] = own;
  if (last === undefined)
    throw new InterventionError(
      `no commit of its own was found on the branch of task ${taskId}: name the commit with --commit, or say what you took with ofs note ${taskId} "<text>"`,
    );
  if (others.length > 0)
    throw new InterventionError(
      `task ${taskId} has commits in ${own.length} repositories: name the one that was taken with --commit (${own.map((o) => `${o.commit.slice(0, 12)} in ${o.repo}`).join(", ")})`,
    );
  return last;
}

/** Throws for what cannot be a branch name. Whether the branch exists is not looked at. */
function assertBranchName(branch: string): void {
  if (!/^[^\s\p{Cc}]+$/u.test(branch))
    throw new InterventionError(
      `--branch ${JSON.stringify(branch)} is not a branch name`,
    );
}

/** What was recorded, with the task as it now reads. */
function recorded(
  { entry, store, task }: ReturnType<typeof locateTask>,
  intervention: Intervention,
): RecordedIntervention {
  return {
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
    intervention,
  };
}

/**
 * Records that the task's work was taken to `branch` at `commit` (default: the last commit of the
 * task's branch). It makes no branch and moves nothing.
 */
export async function recordTake(
  runtime: Runtime,
  named: string,
  take: { branch: string; commit?: string; text?: string },
  actor: InterventionActor,
): Promise<RecordedIntervention> {
  const who = madeBy(runtime, actor, "record a take");
  assertBranchName(take.branch);
  const found = locateTask(runtime, named);
  const { store, task } = found;
  // Before any git: the caller is told that the task runs, not that a commit is missing.
  assertTakeable(store, task.id);
  const taken =
    take.commit === undefined
      ? lastCommitOf(store, task.id)
      : await commitOf(
          runtime,
          store,
          task.id,
          take.commit,
          `Say what you took with ofs note ${task.id} "<text>"`,
        );
  // By name: the folder the commit was found in is a path of this machine, and stays out of the log.
  const { commit, repo } = taken;
  const work: Parameters<typeof writeTake>[2] = {
    commit,
    repo,
    branch: take.branch,
  };
  if (take.text !== undefined) work.text = take.text;
  return recorded(found, writeTake(store, task.id, work, who));
}

/** Records in words what was done to a task, in any status. `kind` is `note` when not given. */
export function recordNote(
  runtime: Runtime,
  named: string,
  note: { text: string; kind?: string },
  actor: InterventionActor,
): RecordedIntervention {
  const kind = noteKind(note.kind ?? "note");
  const who = madeBy(runtime, actor, "note a task");
  const found = locateTask(runtime, named);
  const written = { kind, text: note.text };
  return recorded(found, writeNote(found.store, found.task.id, written, who));
}
