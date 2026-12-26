/** The work of `ofs resume`; `src/cli/commands/resume.ts` declares the command. */
import { delegateActor } from "../../runtime/actor.js";
import { getTask } from "../../runtime/api.js";
import { resumeTaskAsDelegate } from "../../runtime/delegate-commands.js";
import { taskFinallySteps } from "../../runtime/finally.js";
import { resumeTask } from "../../runtime/human.js";
import { locateTask } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import { whyNot } from "../../runtime/why-not.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { continueHere } from "../continue.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import {
  formatGate,
  formatRepositories,
  taskName,
  withRuntime,
  type NamedTask,
} from "../shared.js";
import { taskIdOf } from "../task-ref.js";
import { continueAfter } from "./answer.js";

const COMMAND = { name: "resume", action: "resume a task" } as const;

export interface ResumeFlags {
  note?: string;
  /** `--as <delegate>`: resume a paused task as a delegate this machine declares, not as a person. */
  as?: string;
  json?: boolean;
}

/** Ends the pause of the task; throws when whoever gives the command may not, or none stands. */
function endPause(
  context: CliContext,
  runtime: Runtime,
  { id, ticket }: NamedTask,
  opts: ResumeFlags,
): void {
  const giver = commandGiver(context, runtime, COMMAND, opts.as);
  const note = opts.note === undefined ? {} : { note: opts.note };
  if (giver.delegate === undefined)
    resumeTask(runtime, id, { ...giver, ...note });
  else resumeTaskAsDelegate(runtime, id, { ...giver, ...note });
  if (opts.json !== true)
    context.io.stdout(
      `${taskName(id, ticket)} is resumed${asDelegateText(opts.as)}\n`,
    );
}

export function resumeAction(
  context: CliContext,
  taskId: string,
  opts: ResumeFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const task = getTask(runtime, await taskIdOf(runtime, taskId, runtime));
    // Every line names the task as a run does: its id with its ticket key beside it.
    const named = taskName(task.id, task.ticket);
    const { store } = locateTask(runtime, task.id);
    // A note and a delegate belong to the end of a pause: a task that is not paused refuses them.
    const paused = store.pauses.of(task.id) !== undefined;
    if (paused || (opts.note ?? opts.as) !== undefined)
      endPause(context, runtime, task, opts);
    // A task whose end still owes `x-ofs.finally` steps is not `finished` here: this process runs
    // them, as `ofs start` would (the crash rule, docs/execution.md).
    const { is } = whyNot(store, task.id, {
      steps: () => taskFinallySteps(store, task.id),
    });
    if (!opts.json && is === "finished") {
      io.stdout(
        `${named} is ${task.status}${task.status === "failed" ? `; retry it with: ofs retry ${task.id}` : ""}\n`,
      );
      if (task.status === "completed")
        io.stdout(formatRepositories(task.repositories));
      return task.status === "completed" ? EXIT.ok : EXIT.failed;
    }
    if (!opts.json && is === "gate") {
      io.stdout(`${named} waits at a gate; answer it first\n`);
      for (const gate of task.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    }
    if (paused)
      return continueAfter(runtime, io, task, {
        run: true,
        json: opts.json === true,
        actor: opts.as === undefined ? undefined : delegateActor(opts.as),
      });
    // Runs here even when a runner is alive: the task's lease keeps one runner per task.
    return continueHere(runtime, io, task.id, opts.json === true);
  });
}
