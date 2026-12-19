import { readAttachments } from "../../documents/files.js";
import { isTier } from "../../review/risk.js";
import {
  runtimeProcessAlive,
  startTask,
  type StartOptions,
} from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { EventPrinter, json, reportOutcome, withRuntime } from "../shared.js";

/** What `ofs run` takes from the command line. */
interface RunOptions {
  factory?: string;
  stage?: string;
  risk?: string;
  ticket?: string;
  onto?: string;
  attach?: string[];
  detach?: boolean;
  json?: boolean;
}

/** The options of one `ofs run`, apart from its hooks and the documents it attaches. */
function startOptions(request: string, opts: RunOptions): StartOptions {
  const start: StartOptions = { request };
  if (opts.factory !== undefined) start.factory = opts.factory;
  if (opts.stage !== undefined) start.entryStage = opts.stage;
  if (opts.risk !== undefined && isTier(opts.risk)) start.risk = opts.risk;
  if (opts.ticket !== undefined) start.ticket = opts.ticket;
  if (opts.onto !== undefined) start.onto = opts.onto;
  if (opts.detach) start.detach = true;
  return start;
}

/** `ofs run "<request>" [--factory F] [--stage S] [--risk T] [--ticket K] [--onto T] [--attach F] [--detach] [--json]` */
export const runCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("run")
      .description(
        "Create a task and run it here until it completes, fails or waits at a gate",
      )
      .argument("<request>", "what the task should do")
      .option(
        "--factory <factory>",
        "factory name, id or path (default: chosen from the current directory)",
      )
      .option(
        "--stage <stage>",
        "start at this stage instead of the blueprint start",
      )
      .option(
        "--risk <tier>",
        "declare a risk tier for review stages: low, medium or high (it can raise the computed tier, never lower it)",
      )
      .option(
        "--ticket <key>",
        "the key of the ticket this task belongs to; the pull request's description links it through the factory's tracker (docs/delivery.md)",
      )
      .option(
        "--onto <task>",
        "start this task on top of another task of the same factory: its workspace is prepared from that task's branch and its pull request is opened against it (docs/delivery.md)",
      )
      .option(
        "--attach <file>",
        "attach a document to the task (.html, .htm, .md or .txt; repeatable)",
        (file: string, all: string[] = []) => [...all, file],
      )
      .option(
        "--detach",
        "only queue the task; a runtime process (ofs start) runs it",
      )
      .option("--json", "print only the result, as JSON")
      .action((request: string, opts: RunOptions) =>
        withRuntime(context, async (runtime) => {
          if (opts.risk !== undefined && !isTier(opts.risk)) {
            io.stderr(
              `error: --risk must be low, medium or high, not ${JSON.stringify(opts.risk)}\n`,
            );
            return EXIT.usage;
          }
          const attached = readAttachments(runtime.cwd, opts.attach ?? []);
          if ("problem" in attached) {
            io.stderr(`error: --attach ${attached.problem}\n`);
            return EXIT.usage;
          }
          const printer = new EventPrinter(io);
          const start = startOptions(request, opts);
          if (attached.documents.length > 0)
            start.documents = attached.documents;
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
              io.stdout(`queued task ${task.id} in ${task.factory.name}\n`);
              if (!runtimeProcessAlive(runtime))
                io.stdout(
                  "no runtime process is running; start one with: ofs start (or run it here with: ofs resume " +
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
        }),
      );
  },
};
