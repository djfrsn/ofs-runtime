import type { Command } from "commander";
import type { ScoreAgreementFlags, ScoreFlags } from "../actions/score.js";
import type { MeasureDeps } from "../../measure/deps.js";
import type { CliCommand } from "../context.js";
import { lazyRuntimeMeasureDeps } from "../measure-deps.js";

/**
 * `ofs score <task> [--scorer <name>]`: scores a finished task with the factory's scorers.
 * `ofs score agreement <scorer> --labels <file>`: compares human labels with the judge's.
 *
 * Without `deps` the command is not wired to a runtime assembly and says so when it runs
 * (`notWiredMeasureDeps`); the CLI registers `scoreCommand`, which is wired.
 */
export function createScoreCommand(deps?: MeasureDeps): CliCommand {
  return {
    register(program, context) {
      const score = program
        .command("score")
        .description(
          "Score a finished task with the factory's scorers (LLM judges; unvalidated until `ofs score agreement` validates them)",
        )
        .argument(
          "[task]",
          "task id, e.g. t-k3m9qa, or a ticket key only one task of the factory carries (--task for a key this command reads as a subcommand, such as agreement)",
        )
        .option(
          "--task <task>",
          "the task to score, instead of the argument: the way to name a task whose ticket key is a subcommand of this command (agreement)",
        )
        .option(
          "--scorer <name>",
          "only this scorer (slug or name); a named scorer ignores samplingRate",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option(
          "--ignore-sampling",
          "score even tasks that samplingRate leaves out",
        )
        .option(
          "--force",
          "score again targets already scored under the current rubric",
        )
        .option("--json", "print the results as JSON")
        .action(async (task: string | undefined, opts: ScoreFlags) => {
          const { scoreAction } = await import("../actions/score.js");
          await scoreAction(context, deps, task, opts);
        });

      score
        .command("agreement")
        .description(
          "Compare human labels with the judge's labels and record whether the scorer is validated",
        )
        .argument("<scorer>", "scorer slug or name")
        .requiredOption(
          "--labels <file>",
          "YAML or JSON mapping of task ids (or <task>/<target>) to labels, written by a human",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option("--json", "print the agreement record as JSON")
        .action(async (selector: string, _own: unknown, command: Command) => {
          // `score` sees the whole command line first and keeps the flags it also declares.
          const opts = command.optsWithGlobals<ScoreAgreementFlags>();
          const { scoreAgreementAction } = await import("../actions/score.js");
          await scoreAgreementAction(context, deps, selector, opts);
        });
    },
  };
}

/** The command as the CLI registers it: connected to the runtime assembly of this invocation. */
export const scoreCommand: CliCommand = {
  register(program, context) {
    createScoreCommand(lazyRuntimeMeasureDeps(context)).register(
      program,
      context,
    );
  },
};
