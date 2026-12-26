/**
 * Which tasks `ofs score last` scores (docs/measure.md, "Scoring several at once"): the ones that
 * ended last, of those the scorer applies to and whose change can still be read.
 */
import { changeCanBeRead } from "./code.js";
import { targetsLeft, type ScoreTaskOptions } from "./score.js";
import type { EffectiveScorer } from "./scorers.js";

export interface LastPlan {
  /** Newest end first, each with the judge calls it needs: none when it is scored already. */
  tasks: Array<{ taskId: string; calls: number }>;
  /** Finished tasks passed over on the way: they changed nothing, or it cannot be read any more. */
  unreadable: number;
}

/** The tasks that ended, the newest end first. A score adds to a task's log and is no end. */
function byEnd(store: ScoreTaskOptions["store"]): string[] {
  const ended = new Set<string>();
  const ends = store.rawEvents({ types: ["task.completed", "task.failed"] });
  for (const { taskId } of [...ends].toReversed()) ended.add(taskId);
  return [...ended];
}

/** Up to `n` tasks. One that is scored already counts, so the same command goes on after a stop. */
export async function planLast(
  {
    factory,
    store,
    checkouts = {},
  }: Pick<ScoreTaskOptions, "factory" | "store" | "checkouts">,
  scorer: EffectiveScorer,
  n: number,
): Promise<LastPlan> {
  const plan: LastPlan = { tasks: [], unreadable: 0 };
  for (const taskId of byEnd(store)) {
    if (plan.tasks.length === n) break;
    const status = store.getTask(taskId)?.status;
    // A task that was retried after its end is not finished.
    if (status !== "completed" && status !== "failed") continue;
    const events = store.events(taskId);
    const { touched, left } = targetsLeft(factory, events, scorer);
    if (touched === 0) continue;
    const { paths } = store;
    if (await changeCanBeRead({ paths, taskId, events, checkouts }))
      plan.tasks.push({ taskId, calls: left });
    else plan.unreadable += 1;
  }
  return plan;
}
