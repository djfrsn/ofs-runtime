/** The work of `ofs run`; `src/cli/commands/run.ts` declares the command. */
import { readAttachments } from "../../documents/files.js";
import {
  runtimeProcessAlive,
  startTask,
  type StartOptions,
} from "../../runtime/api.js";
import { commandActor } from "../../runtime/actor.js";
import { type NewTask, NewTaskError } from "../../runtime/new-task.js";
import { LookupError } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { readCriteriaText } from "../criteria-file.js";
import { EXIT } from "../exit.js";
import { EventPrinter } from "../continue.js";
import { json, reportOutcome, taskName, withRuntime } from "../shared.js";

/** What `ofs run` takes from the command line. */
export interface RunOptions {
  factory?: string;
  stage?: string;
  risk?: string;
  /** `<level>` (the role `implementer`) or `<role>=<level>`, once per role. */
  effort?: string[];
  /** A text file with the acceptance criteria of the request. */
  criteria?: string;
  /** A friendly label for the task. */
  name?: string;
  ticket?: string;
  onto?: string;
  /** The branch the task starts from and lands on. */
  branch?: string;
  /** The branch it lands on, when that is another. */
  landsIn?: string;
  causedBy?: string;
  attach?: string[];
  detach?: boolean;
  json?: boolean;
}

/** The task of one `ofs run`, with the files its options name read. */
function newTaskOf(
  runtime: Runtime,
  request: string,
  opts: RunOptions,
): NewTask {
  const { cwd } = runtime;
  return {
    request,
    entryStage: opts.stage,
    risk: opts.risk,
    name: opts.name,
    ticket: opts.ticket,
    onto: opts.onto,
    targetBranch: opts.branch,
    landsIn: opts.landsIn,
    causedBy: opts.causedBy === undefined ? undefined : { task: opts.causedBy },
    effort: opts.effort,
    documents: readAttachments(cwd, opts.attach ?? []),
    criteriaText:
      opts.criteria === undefined
        ? undefined
        : readCriteriaText(cwd, opts.criteria),
    actor: commandActor(runtime),
  };
}

/** A field that is wrong, said of the option that gave it. */
function namedByOption(
  error: NewTaskError,
  { criteria }: RunOptions,
): LookupError {
  const { field, problem } = error;
  const option = new Map<string, string>([
    ["risk", "--risk"],
    ["effort", "--effort"],
    ["documents", "--attach"],
    ["targetBranch", "--branch:"],
    ["landsIn", "--lands-in:"],
    ["criteria", `--criteria ${criteria ?? ""}`],
  ]).get(field);
  return option === undefined ? error : new LookupError(`${option} ${problem}`);
}

/** Creates the task and runs it here until it completes, fails or waits at a gate. */
export function runAction(
  context: CliContext,
  request: string,
  opts: RunOptions,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const printer = new EventPrinter(io);
    const start: StartOptions = {
      ...newTaskOf(runtime, request, opts),
      factory: opts.factory,
      detach: opts.detach,
      // A wait for the next run of a command stage goes to standard error, with the time,
      // also with `--json`: the JSON on standard output stays one object (docs/cli.md).
      onRetryWait: (message) => io.stderr(`${message}\n`),
    };
    if (!opts.json) {
      start.onEvent = printer.push;
      start.onWait = (message: string) => io.stdout(`${message}\n`);
      start.onFollow = (message: string) => io.stdout(`${message}\n`);
      // At once, before the task runs, and beside standard output: whoever reads the new task's
      // id there finds no other task's in front of it.
      start.onEarlier = (message: string) => io.stderr(`${message}\n`);
    }
    const result = await startTask(runtime, start).catch((error: unknown) => {
      throw error instanceof NewTaskError ? namedByOption(error, opts) : error;
    });
    const { task, outcome } = result;
    if (!outcome) {
      if (opts.json) json(io, result);
      else {
        // The key beside the id, so a queued task says which slice of the plan it is (403).
        io.stdout(
          `queued ${taskName(task.id, task.ticket, task.name)} in ${task.factory.name}\n`,
        );
        if (!runtimeProcessAlive(runtime))
          io.stdout(
            "no runner is running; start one with: ofs start (or run it here with: ofs resume " +
              task.id +
              ")\n",
          );
      }
      return EXIT.ok;
    }
    if (opts.json) {
      json(io, result);
      return outcome.status === "failed" || outcome.status === "cancelled"
        ? EXIT.failed
        : EXIT.ok;
    }
    return reportOutcome(io, outcome);
  });
}
