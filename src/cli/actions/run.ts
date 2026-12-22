/** The work of `ofs run`; `src/cli/commands/run.ts` declares the command. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readAttachments } from "../../documents/files.js";
import { parseCriteria, type ParsedCriteria } from "../../exec/criteria.js";
import { parseEffort } from "../../exec/effort.js";
import { isTier } from "../../review/risk.js";
import {
  runtimeProcessAlive,
  startTask,
  type StartOptions,
} from "../../runtime/api.js";
import { commandActor } from "../../runtime/actor.js";
import type { CliContext } from "../context.js";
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
  attach?: string[];
  detach?: boolean;
  json?: boolean;
}

/**
 * The first problem of the options that is the person's to fix, as the message the command
 * prints (`error: <problem>`); undefined when there is none. The documents `--attach` names are
 * read separately: that needs the runtime's directory.
 */
function optionsProblem(opts: RunOptions): string | undefined {
  if (opts.risk !== undefined && !isTier(opts.risk))
    return `--risk must be low, medium or high, not ${JSON.stringify(opts.risk)}`;
  const effort = parseEffort(opts.effort ?? []);
  if ("problem" in effort) return `--effort ${effort.problem}`;
  return undefined;
}

/** The criteria of the file `--criteria` names, relative to `cwd`, or the problem that stops the command. */
function readCriteria(cwd: string, path: string): ParsedCriteria {
  let text: string;
  try {
    text = readFileSync(resolve(cwd, path), "utf8");
  } catch {
    return { problem: `${path}: no such file, or it cannot be read` };
  }
  const parsed = parseCriteria(text);
  return parsed.criteria === undefined
    ? { problem: `${path} ${parsed.problem}` }
    : parsed;
}

/** The options of one `ofs run`, apart from its hooks and the documents it attaches. */
function startOptions(request: string, opts: RunOptions): StartOptions {
  const start: StartOptions = { request };
  if (opts.factory !== undefined) start.factory = opts.factory;
  if (opts.stage !== undefined) start.entryStage = opts.stage;
  if (opts.risk !== undefined && isTier(opts.risk)) start.risk = opts.risk;
  if (opts.name !== undefined) start.name = opts.name;
  if (opts.ticket !== undefined) start.ticket = opts.ticket;
  if (opts.onto !== undefined) start.onto = opts.onto;
  if (opts.detach) start.detach = true;
  // Checked by `optionsProblem` before this is called, so only a good effort reaches the task.
  const effort = parseEffort(opts.effort ?? []);
  if (!("problem" in effort) && Object.keys(effort.effort).length > 0)
    start.effort = effort.effort;
  return start;
}

/** Creates the task and runs it here until it completes, fails or waits at a gate. */
export function runAction(
  context: CliContext,
  request: string,
  opts: RunOptions,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const problem = optionsProblem(opts);
    if (problem !== undefined) {
      io.stderr(`error: ${problem}\n`);
      return EXIT.usage;
    }
    const attached = readAttachments(runtime.cwd, opts.attach ?? []);
    if ("problem" in attached) {
      io.stderr(`error: --attach ${attached.problem}\n`);
      return EXIT.usage;
    }
    const printer = new EventPrinter(io);
    const start = startOptions(request, opts);
    start.actor = commandActor(runtime);
    if (opts.criteria !== undefined) {
      const read = readCriteria(runtime.cwd, opts.criteria);
      if (read.criteria === undefined) {
        io.stderr(`error: --criteria ${read.problem}\n`);
        return EXIT.usage;
      }
      start.criteria = read.criteria;
    }
    if (attached.documents.length > 0) start.documents = attached.documents;
    // A wait for the next run of a command stage goes to standard error, with the time,
    // also with `--json`: the JSON on standard output stays one object (docs/cli.md).
    start.onRetryWait = (message: string) => io.stderr(`${message}\n`);
    if (!opts.json) {
      start.onEvent = printer.push;
      start.onWait = (message: string) => io.stdout(`${message}\n`);
      start.onFollow = (message: string) => io.stdout(`${message}\n`);
    }
    const result = await startTask(runtime, start);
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
