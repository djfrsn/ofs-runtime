/** The work of `ofs bench accept` and `ofs bench leave-out`, which are a person's alone. */
import { personActor } from "../../runtime/actor.js";
import { decideTasks } from "../../runtime/bench-decide.js";
import { chooseFactory } from "../../runtime/choose-factory.js";
import { taskStateText } from "../bench-task-text.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { withRuntime } from "../shared.js";

export async function benchDecideAction(
  context: CliContext,
  accepted: boolean,
  { suite, tasks }: { suite: string; tasks: string[] },
  opts: { reason: string; factory?: string },
): Promise<void> {
  await withRuntime(context, async (runtime) => {
    humanTerminal(context, runtime, "decide on a benchmark task");
    const entry = await chooseFactory(runtime, opts.factory);
    const states = await decideTasks(
      runtime,
      entry,
      { suite, tasks, accepted, reason: opts.reason },
      personActor(runtime),
    );
    context.io.stdout(states.map((s) => taskStateText(suite, s)).join(""));
    return EXIT.ok;
  });
}
