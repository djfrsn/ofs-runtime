/** The work of `ofs doctor`; `src/cli/commands/doctor.ts` declares the command. */
import { existsSync } from "node:fs";
import { checkConfigured, checkMachine } from "../../doctor/checks.js";
import type { DoctorCheck, DoctorHost } from "../../doctor/types.js";
import { commandEnvNames } from "../../exec/command-env.js";
import { factoryPaths } from "../../exec/home.js";
import { Store } from "../../exec/store.js";
import {
  FactoryNotRunnableError,
  type Runtime,
} from "../../runtime/runtime.js";
import { sizeText, taskScratch } from "../../runtime/scratch.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { printCommandEnv } from "../format.js";
import { oldSpelling } from "../old-spelling.js";
import { json, withRuntime } from "../shared.js";

/** The flags of `ofs doctor`, as commander hands them over. */
export interface DoctorFlags {
  json?: boolean;
  /** False with the old spelling `--no-sessions`. */
  sessions: boolean;
  offline?: boolean;
}

/** This machine as a run has it: each factory is prepared as one would prepare it. */
function runtimeHost(runtime: Runtime, offline: boolean): DoctorHost {
  return {
    env: runtime.env,
    cwd: runtime.cwd,
    home: runtime.home,
    forge: runtime.forge,
    factory: async (entry) => {
      try {
        // `--offline` reaches no remote: a branch source is read as it was last fetched (417).
        return await runtime.prepare(
          entry,
          offline
            ? await runtime.source(entry, undefined, {
                withState: false,
                fetch: false,
              })
            : undefined,
        );
      } catch (error) {
        if (!(error instanceof FactoryNotRunnableError)) throw error;
        return { problem: error.message, diagnostics: error.diagnostics };
      }
    },
    release: (entry) => runtime.release(entry),
  };
}

/** The scratch folders of this home together. */
interface ScratchTotal {
  tasks: number;
  bytes: number;
  /** Factories whose state could not be read, so that their tasks are not counted. */
  unread: number;
}

/**
 * How many tasks have a scratch folder on this home, and what they hold together. Not a check: the
 * checks are the control room's too, and adding up the folders is too slow for a page.
 *
 * Each state is opened for reading alone, so that looking makes and migrates none, and one that
 * cannot be read costs its own tasks and not the report.
 */
function scratchTotal(runtime: Runtime): ScratchTotal {
  const total: ScratchTotal = { tasks: 0, bytes: 0, unread: 0 };
  for (const { name, path } of runtime.factories()) {
    try {
      const paths = factoryPaths({ name, root: path }, runtime.env);
      if (!existsSync(paths.stateDb)) continue;
      const store = Store.openReadOnly(paths);
      try {
        const folders = store
          .listTasks()
          .flatMap((task) => taskScratch(store, task.id) ?? []);
        total.tasks += folders.length;
        for (const { bytes } of folders) total.bytes += bytes;
      } finally {
        store.close();
      }
    } catch {
      total.unread += 1;
    }
  }
  return total;
}

function scratchLine(total: ScratchTotal): string {
  const unread =
    total.unread === 0
      ? ""
      : `; not counted: ${total.unread} ${total.unread === 1 ? "factory" : "factories"} whose state cannot be read`;
  if (total.tasks === 0) return `scratch folders: none${unread}\n`;
  const tasks = `${total.tasks} task${total.tasks === 1 ? "" : "s"}`;
  return `scratch folders: ${tasks}, ${sizeText(total.bytes)} together (ofs show <task> says what one holds; ofs clean removes a finished task's)${unread}\n`;
}

function printChecks(
  io: CliIO,
  checks: readonly DoctorCheck[],
  failed: boolean,
): void {
  for (const c of checks)
    io.stdout(`${c.status.padEnd(4)}  ${c.check}: ${c.detail}\n`);
  io.stdout(failed ? "some checks failed\n" : "all checks passed\n");
}

/** The work of `ofs doctor`: checks this machine without sending a prompt to any model. */
export function doctorAction(
  context: CliContext,
  opts: DoctorFlags,
): Promise<void> {
  if (!opts.sessions)
    oldSpelling(context.io, "ofs doctor --no-sessions", "ofs doctor --offline");
  return withRuntime(context, async (runtime) => {
    const offline = opts.offline === true;
    const host = runtimeHost(runtime, offline);
    const machine = await checkMachine(host);
    const config = runtime.config();
    const { sessions, checks: configured } = await checkConfigured(
      host,
      config,
      { sessions: opts.sessions, offline },
    );
    const checks = [...machine.checks, ...configured];
    const scratch = scratchTotal(runtime);
    const commandEnv = commandEnvNames({
      parent: runtime.env,
      pass: config.commands.env.pass,
    });

    const failed = checks.some((c) => c.status === "fail");
    if (opts.json)
      json(context.io, {
        ok: !failed,
        home: machine.home,
        sessions,
        checks: checks.map(({ status, check, detail }) => ({
          status,
          check,
          detail,
        })),
        scratch,
        commandEnv,
      });
    else {
      printChecks(context.io, checks, failed);
      context.io.stdout(scratchLine(scratch));
      printCommandEnv(context.io, commandEnv);
    }
    return failed ? EXIT.failed : EXIT.ok;
  });
}
