import { isTier } from "../../review/risk.js";
import { runtimeProcessAlive, startTask } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { EventPrinter, json, reportOutcome, withRuntime } from "../shared.js";

/** `ofs run "<request>" [--factory F] [--stage S] [--risk T] [--detach] [--json]` */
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
        "--detach",
        "only queue the task; a runtime process (ofs start) runs it",
      )
      .option("--json", "print only the result, as JSON")
      .action(
        (
          request: string,
          opts: {
            factory?: string;
            stage?: string;
            risk?: string;
            detach?: boolean;
            json?: boolean;
          },
        ) =>
          withRuntime(context, async (runtime) => {
            if (opts.risk !== undefined && !isTier(opts.risk)) {
              io.stderr(
                `error: --risk must be low, medium or high, not ${JSON.stringify(opts.risk)}\n`,
              );
              return EXIT.usage;
            }
            const printer = new EventPrinter(io);
            const result = await startTask(runtime, {
              request,
              ...(opts.factory !== undefined ? { factory: opts.factory } : {}),
              ...(opts.stage !== undefined ? { entryStage: opts.stage } : {}),
              ...(opts.risk !== undefined && isTier(opts.risk)
                ? { risk: opts.risk }
                : {}),
              ...(opts.detach ? { detach: true } : {}),
              ...(opts.json
                ? {}
                : {
                    onEvent: printer.push,
                    onWait: (message: string) => io.stdout(`${message}\n`),
                    onFollow: (message: string) => io.stdout(`${message}\n`),
                  }),
            });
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
              return outcome.status === "failed" ||
                outcome.status === "cancelled"
                ? EXIT.failed
                : EXIT.ok;
            }
            return reportOutcome(io, outcome);
          }),
      );
  },
};
