/** The work of `ofs evidence`; `src/cli/commands/evidence.ts` declares the command. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { readBlob } from "../../proof/blobs.js";
import { openFile } from "../../proof/open.js";
import { renderSheet, renderTextSummary } from "../../proof/sheet.js";
import { proofSummary } from "../../proof/summary.js";
import { factoryRef, locateTask, storedTicket } from "../../runtime/records.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface EvidenceFlags {
  out?: string;
  open?: boolean;
  json?: boolean;
}

/** What every result of this command names the task by (decision D-key-2). */
interface EvidenceTask {
  task: string;
  ticket?: string | undefined;
}

export function evidenceAction(
  context: CliContext,
  named: string,
  opts: EvidenceFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (D-key-2).
    const { entry, store, task } = locateTask(
      runtime,
      await taskIdOf(runtime, named, runtime),
    );
    const taskId = task.id;
    // The key beside the id, so a sheet asked for by key says which task it is of (D-key-2).
    const ticket = storedTicket(store, taskId);
    const whose: EvidenceTask = { task: taskId, ticket };
    const events = store.events(taskId);
    const summary = proofSummary(events);
    if (summary.plan === null) {
      if (opts.json)
        json(io, {
          ...whose,
          factory: factoryRef(entry),
          sheet: null,
          summary,
        });
      else io.stdout(renderTextSummary(events, taskName(taskId, ticket)));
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
      opts.open !== false && !opts.json ? openFile(file, runtime.env) : false;
    if (opts.json) {
      json(io, { ...whose, factory: factoryRef(entry), sheet: file, summary });
      return EXIT.ok;
    }
    const passed = summary.criteria.filter((c) => c.status === "passed").length;
    io.stdout(`evidence sheet of ${taskName(taskId, ticket)}: ${file}\n`);
    io.stdout(
      `  ${passed} of ${summary.criteria.length} criteria proven by the runtime${summary.plan.approved ? "" : " (the plan was not approved)"}\n`,
    );
    for (const c of summary.criteria)
      io.stdout(`  ${c.status.replace("_", " ")}: ${c.id} ${c.text}\n`);
    if (summary.tamper.length > 0)
      io.stdout(`  tamper flags: ${summary.tamper.length}\n`);
    if (opened) io.stdout("  opened with the default application\n");
    return EXIT.ok;
  });
}
