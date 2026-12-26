/**
 * What `ofs reopen` does once it is settled who gives the command: a person (`human.ts`) or a
 * delegate given it (`delegate-commands.ts`). Beside them only the answer to a version
 * (`version-answer.ts`), which those two call, imports this module, and nothing here checks who acts. The rule and the record are `src/exec/reopen-plan.ts` and `src/exec/reopen.ts`.
 */
import { askMerged } from "../deliver/merged.js";
import {
  PROGRAM_TIMEOUT_MS,
  programPath,
  TOOL_ENV,
} from "../deliver/programs.js";
import { toolRunner } from "../deliver/target.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { FactoryCopyError, taskFactory } from "../exec/factory-copy.js";
import { BlueprintIndex } from "../exec/graph.js";
import { rootRunId } from "../exec/ids.js";
import { mergeNoticed } from "../exec/intervention-noticed.js";
import { InterventionError, type Who } from "../exec/interventions.js";
import { landedOf } from "../exec/landed.js";
import { reopenTask as writeReopen } from "../exec/reopen.js";
import {
  planReopen,
  type Reopening,
  undecidedPull,
} from "../exec/reopen-plan.js";
import type { NewEvent } from "../exec/events.js";
import { howToRecord } from "./landed-task.js";
import { stageGone } from "./present-factory.js";
import { taskSummary, type TaskSummary } from "./records.js";
import type { Runtime } from "./runtime.js";
import type { FoundTask } from "./task-commands.js";

/** A task that was opened again. */
export interface ReopenedTask {
  task: TaskSummary;
  round: number;
  /** The stage it begins at, and every stage that runs again. */
  from: string;
  again: string[];
  /** The new branch, when the change before had landed. */
  branch?: string;
}

/** The stages of the blueprint the task runs under. */
function graphOf({ entry, store, task }: FoundTask): BlueprintIndex {
  try {
    return BlueprintIndex.of(taskFactory(store, task.id, entry.path).factory);
  } catch (error) {
    if (error instanceof FactoryCopyError)
      throw new InterventionError(error.message);
    throw error;
  }
}

/**
 * The merge the forge knows of and the task's log does not. Refused while the forge does not say:
 * whether the round begins on a new branch depends on it, and it cannot be put right afterwards.
 */
async function mergeUnseen(
  runtime: Runtime,
  { store, task }: FoundTask,
): Promise<NewEvent | undefined> {
  const pull = undecidedPull(store, task);
  if (pull === undefined) return undefined;
  const unknown = (why: string) =>
    new InterventionError(
      `task ${task.id} was not opened: the forge did not say whether ${pull.url} is merged (${why}), and after a merge the round begins on a new branch. Try again when it answers; ${howToRecord(task.id)}`,
    );
  const { pass } = runtime.config().commands.env;
  const env = buildCommandEnv({ parent: runtime.env, pass }, TOOL_ENV);
  const gh = programPath("gh", env);
  if (gh === undefined) throw unknown("gh is not installed");
  const run = toolRunner(env, PROGRAM_TIMEOUT_MS);
  const answer = await askMerged(pull.url, gh, store.paths.dir, run);
  if ("unknown" in answer) throw unknown(answer.unknown);
  if (answer.merged === undefined) return undefined;
  const when = " when the task was opened again";
  return mergeNoticed("delivery", answer.merged, when);
}

/**
 * Looks at all that is to be known before the task is opened again, and gives what writes it, which
 * is decided once more in its transaction. Several can then be written in one.
 */
export async function prepareReopen(
  runtime: Runtime,
  found: FoundTask,
  reopening: Reopening,
  who: Who,
): Promise<() => ReopenedTask> {
  const { entry, store, task } = found;
  const graph = graphOf(found);
  // Refused before anything else is read or asked.
  const plan = planReopen(store, graph, task.id, reopening);
  if ("refused" in plan) throw new InterventionError(plan.refused);
  const gone = await stageGone(runtime, found, plan.from);
  if (gone !== undefined) throw new InterventionError(gone);
  const seen = await mergeUnseen(runtime, found);
  return () => {
    const { round, from, again, branch } = store.transaction(() => {
      if (seen !== undefined && landedOf(store, task) === undefined)
        store.append(task.id, [seen], { runId: rootRunId(task.id) });
      return writeReopen(store, graph, task.id, reopening, who);
    });
    return {
      task: taskSummary(entry, store.getTask(task.id) ?? task, store),
      round,
      from,
      again,
      ...(branch !== undefined && { branch }),
    };
  };
}

/** Opens a completed or failed task again, as `reopenTask` of `src/exec/reopen.ts` says. */
export const reopenLocated = async (
  ...given: Parameters<typeof prepareReopen>
): Promise<ReopenedTask> => (await prepareReopen(...given))();
