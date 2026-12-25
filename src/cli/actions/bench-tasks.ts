/** The work of `ofs bench candidate`, `check` and `tasks`; `src/cli/commands/bench.ts` declares them. */
import { chooseFactory } from "../../runtime/choose-factory.js";
import {
  checkTasks,
  makeCandidate,
  type CheckPlan,
} from "../../runtime/bench-tasks.js";
import { folderSource } from "../../runtime/bench-source.js";
import { statesOf } from "../../runtime/bench-task-read.js";
import { READ_AGAIN } from "../../measure/task-read.js";
import { taskStateText } from "../bench-task-text.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface BenchTaskFlags {
  factory?: string;
  task?: string[];
  json?: boolean;
}

/** `ofs bench candidate <task> <suite>`: a finished task of the factory becomes a task of the suite. */
export async function benchCandidateAction(
  context: CliContext,
  task: string,
  suite: string,
  opts: BenchTaskFlags,
): Promise<void> {
  const { io } = context;
  await withRuntime(context, async (runtime) => {
    const entry = await chooseFactory(runtime, opts.factory);
    const made = await makeCandidate(runtime, entry, { task, suite });
    io.stdout(`${made.file}\n`);
    io.stdout(
      made.names.length === 0
        ? "names: the exam needs none that only the real change has\n"
        : `names the exam needs, to be edited in the file:\n${made.names.map((name) => `  ${name}\n`).join("")}`,
    );
    for (const line of made.notes) io.stderr(`note: ${line}\n`);
    io.stderr(
      `read the file, then check it: ofs bench check ${suite} --task ${made.slug}\n`,
    );
    return EXIT.ok;
  });
}

function planText({ tasks, runs, reads, readers }: CheckPlan): string {
  if (tasks === 0)
    return "nothing is left for this command to run on these tasks\n";
  const copies = `at most ${runs} runs of the exams, each in a fresh copy`;
  const models =
    reads === 0
      ? "no model is asked"
      : `one model call for each of ${reads} (${readers.join(", ")}), asked again at most ${READ_AGAIN} times when an answer cannot be read`;
  return `${tasks} task(s) to check: ${copies}; ${models}\n`;
}

/** `ofs bench check <suite>`: makes the checks the tasks have not passed yet. */
export async function benchCheckAction(
  context: CliContext,
  suite: string,
  opts: BenchTaskFlags,
): Promise<void> {
  const { io } = context;
  await withRuntime(context, async (runtime) => {
    const entry = await chooseFactory(runtime, opts.factory);
    const tasks = opts.task?.length ? opts.task : undefined;
    const states = await checkTasks(
      runtime,
      entry,
      { suite, tasks },
      {
        onPlan: (plan) => io.stderr(planText(plan)),
        onLine: (line) => io.stderr(`${line}\n`),
      },
    );
    if (opts.json) json(io, states);
    else io.stdout(states.map((s) => taskStateText(suite, s)).join(""));
    return states.some(({ checks }) =>
      checks.some(({ check, state }) => check !== "trial" && isWrong(state)),
    )
      ? EXIT.failed
      : EXIT.ok;
  });
}

/** Failed, or not made although it was asked for: what waits for a person is neither. */
const isWrong = (state: string): boolean =>
  state === "failed" || state === "open";

/** `ofs bench tasks <suite>`: how each task of the suite stands. */
export async function benchTasksAction(
  context: CliContext,
  suite: string,
  opts: BenchTaskFlags,
): Promise<void> {
  const { io } = context;
  await withRuntime(context, async (runtime) => {
    const entry = await chooseFactory(runtime, opts.factory);
    const source = await folderSource(runtime, entry);
    const { effective: factory } = await runtime.prepare(entry, source);
    const { states } = statesOf(entry, runtime.env, { factory, suite });
    if (opts.json) json(io, states);
    else io.stdout(states.map((s) => taskStateText(suite, s)).join(""));
    return EXIT.ok;
  });
}
