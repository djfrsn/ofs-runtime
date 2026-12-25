/**
 * What a person decides on a benchmark task (docs/measure.md, "Checking a task"): whether its
 * request covers what its exam asks, on the list a model made. Like the functions of `human.ts` it
 * refuses inside an agent's session, and no delegate, automation or MCP tool has a way to it: an
 * agent that could accept a task would decide what agents are measured by.
 */
import type { Actor } from "../exec/actor.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { shortId } from "../exec/ids.js";
import { openBenchStore } from "../measure/paths.js";
import { MeasureError } from "../measure/scorers.js";
import type { TaskState } from "../measure/task-state-types.js";
import type { RegisteredFactory } from "../registry/config.js";
import { folderSource } from "./bench-source.js";
import { statesOf } from "./bench-task-read.js";
import { assertHuman } from "./human.js";
import type { Runtime } from "./runtime.js";

interface TaskDecision {
  suite: string;
  tasks: readonly string[];
  /** Accept them, or leave them out of every comparison. */
  accepted: boolean;
  reason: string;
}

/** Records the decision on each of the tasks as it is now, and gives how they then stand. */
export async function decideTasks(
  runtime: Runtime,
  entry: RegisteredFactory,
  { suite: selector, tasks, accepted, reason }: TaskDecision,
  actor?: Actor,
): Promise<TaskState[]> {
  assertHuman(runtime, "decide on a benchmark task");
  const why = reason.trim();
  if (why === "") throw new MeasureError("the decision needs a reason");
  const source = await folderSource(runtime, entry);
  const { effective: factory } = await runtime.prepare(entry, source);
  const look = () => statesOf(entry, runtime.env, { factory, suite: selector });
  const { suite, states } = look();
  const chosen = tasks.map((slug) => {
    const state = states.find(({ task }) => task === slug);
    if (state === undefined)
      throw new MeasureError(`suite ${suite.slug} has no task ${slug}`);
    if (state.gaps === undefined)
      throw new MeasureError(
        `no model has compared the request of ${slug} with its exam as they are now, so there is nothing to decide on: ofs bench check ${suite.slug} --task ${slug}`,
      );
    return state;
  });
  const store = openBenchStore(
    { name: entry.name, root: entry.path },
    { env: runtime.env, now: runtime.store(entry).now },
  );
  try {
    store.transaction(() => {
      for (const { task, version } of chosen) {
        const decided: PayloadMap["bench.task.decided"] = {
          suite: suite.slug,
          task,
          version,
          accepted,
          reason: why,
        };
        if (actor !== undefined) decided.actor = actor;
        const id = shortId("c");
        store.append(id, [newEvent("bench.task.decided", decided)], {
          runId: id,
        });
      }
    });
  } finally {
    store.close();
  }
  return look().states.filter(({ task }) => tasks.includes(task));
}
