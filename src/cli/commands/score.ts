import type { Command } from "commander";
import type {
  ScoreAgreementFlags,
  ScoreFlags,
  ScoreListFlags,
} from "../actions/score.js";
import type { MeasureDeps } from "../../measure/deps.js";
import type { CliCommand } from "../context.js";
import { lazyRuntimeMeasureDeps } from "../measure-deps.js";
import { oldSpelling } from "../old-spelling.js";

/**
 * `ofs score <task> [--scorer <name>]`: scores a finished task with the factory's scorers.
 * `ofs score list`: every scorer, whether it is validated and why, its cost and its labels.
 * `ofs score agreement <scorer> [--labels <file>]`: compares human labels with the judge's.
 * `ofs score repeat <scorer>`: judges ten scored tasks a second time.
 * `ofs score last <n> <scorer>`: scores the last n finished tasks whose change can be read.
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
          "Score a finished task with the factory's scorers (LLM judges; the grades of a scorer are hidden until your labels validate it)",
        )
        .argument(
          "[task]",
          "task id, e.g. t-k3m9qa, or a ticket key only one task of the factory carries (--task for a key this command reads as a subcommand: list, agreement, repeat or last)",
        )
        .option(
          "--task <task>",
          "the task to score, instead of the argument: the way to name a task whose ticket key is a subcommand of this command (list, agreement, repeat or last)",
        )
        .option("--scorer <name>", "only this scorer (slug or name)")
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .addOption(
          program
            .createOption(
              "--ignore-sampling",
              "old spelling: a named task is always scored",
            )
            .hideHelp(),
        )
        .option(
          "--force",
          "score again targets already scored under the current rubric",
        )
        .option("--json", "print the results as JSON")
        .on("option:ignore-sampling", () =>
          oldSpelling(
            context.io,
            "ofs score --ignore-sampling",
            "ofs score <task>",
          ),
        )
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
        .option(
          "--labels <file>",
          "YAML or JSON mapping of task ids (or <task>/<target>) to labels, written by a human, added to the labels there are (default: compare those there are again)",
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

      score
        .command("list")
        .description(
          "List the factory's scorers: validated or not and why, how often you agree with each, what its judge cost, how many labels are done",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option("--json", "print the scorers as JSON")
        .action(async (_own: unknown, command: Command) => {
          const opts = command.optsWithGlobals<ScoreListFlags>();
          const { scoreListAction } = await import("../actions/score-list.js");
          await scoreListAction(context, deps, opts);
        });

      score
        .command("repeat")
        .description(
          "Judge ten scored tasks a second time, each in a new conversation, and record how often the label is the same (it calls the judge ten times)",
        )
        .argument("<scorer>", "scorer slug or name")
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option("--json", "print the outcome as JSON")
        .action(async (selector: string, _own: unknown, command: Command) => {
          const opts = command.optsWithGlobals<ScoreListFlags>();
          const { scoreRepeatAction } = await import(
            "../actions/score-list.js"
          );
          await scoreRepeatAction(context, deps, selector, opts);
        });

      score
        .command("last")
        .description(
          "Score the last finished tasks whose change can still be read, and say first how many judge calls that is and what one cost so far",
        )
        .argument("<n>", "how many tasks, e.g. 10")
        .argument("<scorer>", "scorer slug or name, e.g. quality")
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option("--json", "print the results as JSON")
        .action(
          async (
            n: string,
            selector: string,
            _own: unknown,
            command: Command,
          ) => {
            const opts = command.optsWithGlobals<ScoreListFlags>();
            const { scoreLastAction } = await import(
              "../actions/score-last.js"
            );
            await scoreLastAction(context, deps, { n, selector }, opts);
          },
        );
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
