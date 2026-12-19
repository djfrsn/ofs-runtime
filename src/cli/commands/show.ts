import { getTask } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import {
  formatGate,
  formatRepositories,
  json,
  withRuntime,
} from "../shared.js";

/** `ofs show <task> [--json]`: status, position, open gate, outputs. */
export const showCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("show")
      .description(
        "Show a task: status, position, branches and commits, open gates and outputs",
      )
      .argument("<task>", "task id")
      .option("--json", "print as JSON")
      .action((taskId: string, opts: { json?: boolean }) =>
        withRuntime(context, (runtime) => {
          const t = getTask(runtime, taskId);
          if (opts.json) {
            json(io, t);
            return EXIT.ok;
          }
          io.stdout(`task ${t.id} in ${t.factory.name} (${t.factory.id})\n`);
          io.stdout(`  request: ${t.request}\n`);
          io.stdout(
            `  status: ${t.status}${t.failureReason ? ` (${t.failureReason})` : ""}\n`,
          );
          io.stdout(
            `  position: ${t.position.scopes.join(" > ")}: ${t.position.phase}${t.position.stage ? ` ${t.position.stage}` : ""}\n`,
          );
          io.stdout(`  workspace: ${t.workspace}\n`);
          if (t.repositories.length > 0)
            io.stdout(
              `  repositories:\n${formatRepositories(t.id, t.repositories, "    ")}`,
            );
          if (t.costUsd !== undefined)
            io.stdout(`  reported cost: ${t.costUsd} USD\n`);
          for (const gate of t.openGates)
            io.stdout(formatGate(gate).replace(/^/gm, "  "));
          const stages = Object.entries(t.outputs);
          if (stages.length > 0) io.stdout("  outputs:\n");
          for (const [stage, o] of stages)
            io.stdout(
              `    ${stage} (visit ${o.visit}): ${JSON.stringify(o.outputs)}\n`,
            );
          return EXIT.ok;
        }),
      );
  },
};
