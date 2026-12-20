import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  documentContent,
  storedDocument,
  storedDocuments,
} from "../../documents/log.js";
import { locateTask } from "../../runtime/records.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

/**
 * `ofs document <task> <name> [--version n] [--out <file>]`: one document of a task, as it was
 * attached. It reads the event log and the factory's blobs and writes nothing to either, so it
 * is not a human-only command (docs/cli.md).
 */
export const documentCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("document")
      .description(
        "Write one document attached to a task to standard output, or to a file",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .argument(
        "<name>",
        "the document's name in the task (ofs show lists them)",
      )
      .option(
        "--version <n>",
        "which version to write (default: the newest one)",
      )
      .option(
        "--out <file>",
        "write it to this file instead of standard output",
      )
      .action(
        (
          taskId: string,
          name: string,
          opts: { version?: string; out?: string },
        ) =>
          withRuntime(context, (runtime) => {
            if (
              opts.version !== undefined &&
              !/^[1-9][0-9]{0,8}$/.test(opts.version)
            ) {
              io.stderr(
                `error: --version must be a version number of 1 or more, not ${JSON.stringify(opts.version)}\n`,
              );
              return EXIT.usage;
            }
            const { store, task } = locateTask(runtime, taskId);
            const version =
              opts.version === undefined ? undefined : Number(opts.version);
            const found = storedDocument(store, task.id, name, version);
            if (!found) {
              const names = [
                ...new Set(storedDocuments(store, task.id).map((d) => d.name)),
              ];
              io.stderr(
                `error: task ${task.id} has no document ${JSON.stringify(name)}${version === undefined ? "" : ` with version ${version}`}; ${names.length === 0 ? "it has no documents" : `it has: ${names.join(", ")}`}\n`,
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
          }),
      );
  },
};
