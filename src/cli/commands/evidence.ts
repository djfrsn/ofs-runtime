import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { readBlob } from "../../proof/blobs.js";
import { openFile } from "../../proof/open.js";
import { renderSheet, renderTextSummary } from "../../proof/sheet.js";
import { proofSummary } from "../../proof/summary.js";
import { factoryRef, locateTask } from "../../runtime/records.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/** `ofs evidence <task> [--out <file>] [--no-open] [--json]`: the task's evidence sheet. */
export const evidenceCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("evidence")
      .description(
        "Write a task's evidence sheet (one self-contained HTML file, from the event log) and open it",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option(
        "--out <file>",
        "where to write the sheet (default: evidence/<task>.html in the factory state folder)",
      )
      .option("--no-open", "do not open the sheet")
      .option("--json", "print the summary and the path as JSON")
      .action(
        (
          named: string,
          opts: { out?: string; open?: boolean; json?: boolean },
        ) =>
          withRuntime(context, (runtime) => {
            const { entry, store, task } = locateTask(runtime, named);
            const taskId = task.id;
            const events = store.events(taskId);
            const summary = proofSummary(events);
            if (summary.plan === null) {
              if (opts.json)
                json(io, {
                  task: taskId,
                  factory: factoryRef(entry),
                  sheet: null,
                  summary,
                });
              else io.stdout(renderTextSummary(events));
              return EXIT.ok;
            }
            const file =
              opts.out !== undefined
                ? resolve(runtime.cwd, opts.out)
                : join(store.paths.dir, "evidence", `${taskId}.html`);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(
              file,
              renderSheet(events, {
                readBlob: (ref) => readBlob(store.paths.dir, ref),
              }),
            );
            const opened =
              opts.open !== false && !opts.json
                ? openFile(file, runtime.env)
                : false;
            if (opts.json) {
              json(io, {
                task: taskId,
                factory: factoryRef(entry),
                sheet: file,
                summary,
              });
              return EXIT.ok;
            }
            const passed = summary.criteria.filter(
              (c) => c.status === "passed",
            ).length;
            io.stdout(`evidence sheet of task ${taskId}: ${file}\n`);
            io.stdout(
              `  ${passed} of ${summary.criteria.length} criteria proven by the runtime${summary.plan.approved ? "" : " (the plan was not approved)"}\n`,
            );
            for (const c of summary.criteria)
              io.stdout(`  ${c.status.replace("_", " ")}: ${c.id} ${c.text}\n`);
            if (summary.tamper.length > 0)
              io.stdout(`  tamper flags: ${summary.tamper.length}\n`);
            if (opened) io.stdout("  opened with the default application\n");
            return EXIT.ok;
          }),
      );
  },
};
