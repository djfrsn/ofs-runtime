import type {
  AutonomyRecordFlags,
  AutonomyReplayFlags,
} from "../actions/autonomy.js";
import type { CliCommand } from "../context.js";
import { lazyRuntimeMeasureDeps } from "../measure-deps.js";

/**
 * `ofs autonomy replay` and `ofs autonomy record`: what the policy of a gate (`x-ofs.autonomy`)
 * says of past tasks, and how its assessments compare with what a person answered.
 */
export const autonomyCommand: CliCommand = {
  register(program, context) {
    const autonomy = program
      .command("autonomy")
      .description(
        "Look at the policies that say which changes need no person (x-ofs.autonomy; they are recorded and open every gate)",
      );

    autonomy
      .command("replay")
      .description(
        "Say what each past task's result would be under the policy as it is now, and which rule decides; asks no model without --judge",
      )
      .argument(
        "[tasks...]",
        "task ids or ticket keys (default: every task of the factory)",
      )
      .option(
        "--judge",
        "ask the judge again for the finished tasks that steps 1 and 2 leave to it (costs model turns)",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the results as JSON")
      .action(async (tasks: string[], opts: AutonomyReplayFlags) => {
        const { autonomyReplayAction } = await import("../actions/autonomy.js");
        const deps = lazyRuntimeMeasureDeps(context);
        await autonomyReplayAction(context, deps, tasks, opts);
      });

    autonomy
      .command("record")
      .description(
        "Compare each policy's assessments with what a person answered: agreement, and misses apart",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the records as JSON")
      .action(async (opts: AutonomyRecordFlags) => {
        const { autonomyRecordAction } = await import("../actions/autonomy.js");
        const deps = lazyRuntimeMeasureDeps(context);
        await autonomyRecordAction(context, deps, opts);
      });
  },
};
