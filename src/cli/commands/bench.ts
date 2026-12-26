import type { Command } from "commander";
import type { BenchFlags, BenchRunFlags } from "../actions/bench.js";
import type { BenchTaskFlags } from "../actions/bench-tasks.js";
import type { CliCommand, CliContext } from "../context.js";
import { oldOption } from "../old-option.js";

const collect = (value: string, all: string[]): string[] => [...all, value];

const FACTORY = [
  "--factory <name-or-dir>",
  "the factory (default: the factory of the current directory)",
] as const;
const ANY_FACTORY = [
  "--factory <name-or-dir>",
  "look for the run in this factory only",
] as const;
const RUN = ["<run-id>", "run id, e.g. b-k3m9qa"] as const;

/** With the flags `bench` also declares when they stand before the subcommand's name. */
const flagsOf = (command: Command) => command.optsWithGlobals<BenchRunFlags>();
const taskFlags = (command: Command) =>
  command.optsWithGlobals<BenchTaskFlags>();
/**
 * The tasks named after the subcommand's name and before it. `optsWithGlobals` alone gives the list
 * of `bench` in place of the subcommand's, and `bench` has one, empty, when nobody named a task.
 */
const tasksNamed = (command: Command): string[] => [
  ...(command.opts<BenchTaskFlags>().task ?? []),
  ...(taskFlags(command).task ?? []),
];

/** The subcommands that only read. */
function registerReads(bench: Command, context: CliContext): void {
  bench
    .command("list")
    .description("List the factory's queued benchmark runs with their state")
    .option("--json", "print the runs as JSON")
    .option(...FACTORY)
    .action(async (_own: unknown, command: Command) => {
      const { benchListAction } = await import("../actions/bench.js");
      await benchListAction(context, flagsOf(command));
    });
  bench
    .command("show")
    .description(
      "Show a benchmark run: its plan, its state, the cost so far and an estimate of what is left",
    )
    .argument(...RUN)
    .option("--json", "print the run as JSON, with every trial")
    .option(...ANY_FACTORY)
    .action(async (runId: string, _own: unknown, command: Command) => {
      const { benchShowAction } = await import("../actions/bench.js");
      await benchShowAction(context, runId, flagsOf(command));
    });
  bench
    .command("report")
    .description("Print the report of a benchmark run that ended")
    .argument(...RUN)
    .option("--json", "print the report as JSON")
    .option("--out <file.md>", "also write the Markdown report to this file")
    .option(...ANY_FACTORY)
    .action(async (runId: string, _own: unknown, command: Command) => {
      const { benchReportAction } = await import("../actions/bench.js");
      await benchReportAction(context, runId, flagsOf(command));
    });
}

const SUITE = ["<suite>", "suite slug or name"] as const;

/** The subcommands about the tasks of a suite. */
function registerTasks(bench: Command, context: CliContext): void {
  bench
    .command("candidate")
    .description(
      "Make a benchmark task from a finished task whose change landed: its starting commit, its request, its tests as the hidden exam and the names they need",
    )
    .argument("<task>", "task id, ticket key, merged commit or pull request")
    .argument("<suite>", "the suite's folder under benchmarks/")
    .option(...FACTORY)
    .action(
      async (task: string, suite: string, _own: unknown, command: Command) => {
        const { benchCandidateAction } = await import(
          "../actions/bench-tasks.js"
        );
        await benchCandidateAction(context, task, suite, taskFlags(command));
      },
    );
  bench
    .command("check")
    .description(
      "Check the tasks of a suite on the real change each was made from; it says first how many runs of the exams and how many model calls that is",
    )
    .argument(...SUITE)
    .option("--task <slug>", "only this task (repeatable)", collect, [])
    .option("--json", "print how the tasks stand as JSON")
    .option(...FACTORY)
    .action(async (suite: string, _own: unknown, command: Command) => {
      const { benchCheckAction } = await import("../actions/bench-tasks.js");
      const flags = { ...taskFlags(command), task: tasksNamed(command) };
      await benchCheckAction(context, suite, flags);
    });
  bench
    .command("tasks")
    .description("Show how each task of a suite stands on its checks")
    .argument(...SUITE)
    .option("--json", "print how the tasks stand as JSON")
    .option(...FACTORY)
    .action(async (suite: string, _own: unknown, command: Command) => {
      const { benchTasksAction } = await import("../actions/bench-tasks.js");
      await benchTasksAction(context, suite, taskFlags(command));
    });
  for (const [name, accepted, description] of [
    [
      "accept",
      true,
      "Accept tasks whose request a model compared with the exam (a person decides)",
    ],
    [
      "leave-out",
      false,
      "Leave tasks out of every comparison, after a model compared the request with the exam (a person decides)",
    ],
  ] as const)
    bench
      .command(name)
      .description(description)
      .argument(...SUITE)
      .argument("<task...>", "slugs of the tasks")
      .requiredOption("--note <text>", "why")
      .addOption(oldOption("--reason <text>", "--note"))
      .option(...FACTORY)
      .action(
        async (
          suite: string,
          tasks: string[],
          _own: unknown,
          command: Command,
        ) => {
          const { benchDecideAction } = await import(
            "../actions/bench-decide.js"
          );
          await benchDecideAction(
            context,
            accepted,
            { suite, tasks },
            command.optsWithGlobals<{ note: string; factory?: string }>(),
          );
        },
      );
}

/**
 * `ofs bench <suite>` queues a benchmark run for `ofs start`; `list`, `show`, `now`, `cancel` and
 * `report` are about the runs. Starting, hurrying and cancelling one is a person's alone.
 * `candidate`, `check` and `tasks` are about a suite's tasks, and so are `accept` and `leave-out`,
 * which are a person's alone too.
 */
export const benchCommand: CliCommand = {
  register(program, context) {
    const bench = program
      .command("bench")
      .description(
        "Queue a benchmark run of a suite: every configuration x task x trial in a fresh copy, run by ofs start where real tasks leave room (a person starts it)",
      )
      .argument("<suite>", "suite slug or name")
      .option(
        "--name <text>",
        "what to call the run (default: the suite's name)",
      )
      .option(
        "--configuration <name>",
        "only this configuration (repeatable)",
        collect,
        [],
      )
      .option("--task <slug>", "only this task (repeatable)", collect, [])
      .option(
        "--trials <n>",
        "trials per configuration and task (default 3, the least; 1 with one configuration is a try-out)",
      )
      .option(
        "--branch <name>",
        "read the factory from the head of this branch (default: the present commit)",
      )
      .option("--now", "start its trials before the tasks that wait")
      .option("--wait", "wait for the run and print its report")
      .option("--json", "print the run, or with --wait the report, as JSON")
      .option(...FACTORY)
      .action(async (suite: string, opts: BenchFlags) => {
        const { benchQueueAction } = await import("../actions/bench.js");
        await benchQueueAction(context, suite, opts);
      });
    registerReads(bench, context);
    registerTasks(bench, context);
    bench
      .command("now")
      .description("Start a run's trials before the tasks that wait")
      .argument(...RUN)
      .action(async (runId: string) => {
        const { benchNowAction } = await import("../actions/bench.js");
        await benchNowAction(context, runId);
      });
    bench
      .command("cancel")
      .description(
        "Cancel a benchmark run: running trials finish, no other starts, the results stay",
      )
      .argument(...RUN)
      .action(async (runId: string) => {
        const { benchCancelAction } = await import("../actions/bench.js");
        await benchCancelAction(context, runId);
      });
  },
};
