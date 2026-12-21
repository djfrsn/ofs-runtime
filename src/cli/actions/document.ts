/** The work of `ofs document`; `src/cli/commands/document.ts` declares the command. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  documentContent,
  storedDocument,
  storedDocuments,
} from "../../documents/log.js";
import { locateTask } from "../../runtime/records.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface DocumentFlags {
  version?: string;
  out?: string;
}

export function documentAction(
  context: CliContext,
  named: string,
  name: string,
  opts: DocumentFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    if (opts.version !== undefined && !/^[1-9][0-9]{0,8}$/.test(opts.version)) {
      io.stderr(
        `error: --version must be a version number of 1 or more, not ${JSON.stringify(opts.version)}\n`,
      );
      return EXIT.usage;
    }
    // A task id, or a ticket key of the factory the current directory chooses (D-key-2).
    const { store, task } = locateTask(
      runtime,
      await taskIdOf(runtime, named, runtime),
    );
    const taskId = task.id;
    const version =
      opts.version === undefined ? undefined : Number(opts.version);
    const found = storedDocument(store, taskId, name, version);
    if (!found) {
      const names = [
        ...new Set(storedDocuments(store, taskId).map((d) => d.name)),
      ];
      io.stderr(
        `error: task ${taskId} has no document ${JSON.stringify(name)}${version === undefined ? "" : ` with version ${version}`}; ${names.length === 0 ? "it has no documents" : `it has: ${names.join(", ")}`}\n`,
      );
      return EXIT.usage;
    }
    const text = documentContent(store, found);
    if (opts.out === undefined) {
      io.stdout(text);
      return EXIT.ok;
    }
    const file = resolve(runtime.cwd, opts.out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    io.stdout(
      `${found.name} version ${found.version} (${found.kind}, ${found.size} bytes): ${file}\n`,
    );
    return EXIT.ok;
  });
}
