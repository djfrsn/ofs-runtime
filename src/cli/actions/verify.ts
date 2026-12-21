/** The work of `ofs verify`; `src/cli/commands/verify.ts` declares the command. */
import type { Difference } from "../../exec/difference.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { RegistryError, selectFactory } from "../../registry/registry.js";
import type { SelectOptions } from "../../registry/registry.js";
import {
  openReadHome,
  verifyTask,
  verifyTasks,
  type TaskVerificationResult,
} from "../../runtime/read.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { json, taskName } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface VerifyFlags {
  all?: boolean;
  factory?: string;
  json?: boolean;
}

const tasksWord = (n: number): string => `${n} task${n === 1 ? "" : "s"}`;

/** One difference, as one line a person can act on. */
const differenceLine = (d: Difference): string =>
  `  [${d.kind}] ${d.message}\n`;

function printTask(io: CliIO, result: TaskVerificationResult): void {
  const where = `${taskName(result.taskId, result.ticket)} in ${result.factory.name} (${result.factory.id})`;
  if (result.consistent) {
    io.stdout(`${where}: consistent (${result.events} events)\n`);
    return;
  }
  const n = result.differences.length;
  io.stdout(
    `${where}: ${n} difference${n === 1 ? "" : "s"} between its rows and its log (${result.events} events)\n`,
  );
  for (const d of result.differences) io.stdout(differenceLine(d));
  io.stdout(
    "the log is the truth; the rows are the cache the runtime reads when it continues the task (docs/execution.md)\n",
  );
}

function printAll(
  io: CliIO,
  results: readonly TaskVerificationResult[],
  factory: RegisteredFactory | undefined,
): void {
  const factories = new Set(results.map((r) => r.factory.id)).size;
  io.stdout(
    `verified ${tasksWord(results.length)} of ${factory ? `${factory.name} (${factory.id})` : `${factories} registered ${factories === 1 ? "factory" : "factories"}`}\n`,
  );
  const differing = results.filter((r) => !r.consistent);
  for (const r of differing) {
    const kinds = [...new Set(r.differences.map((d) => d.kind))].join(", ");
    // The task's ticket key beside its id, so a row says which slice of the plan it is.
    const named =
      r.ticket === undefined ? r.taskId : `${r.taskId} (ticket ${r.ticket})`;
    io.stdout(
      `  ${r.factory.name} ${named}: ${r.differences.length} difference${r.differences.length === 1 ? "" : "s"} (${kinds})\n`,
    );
  }
  if (differing.length === 0) {
    io.stdout(
      `none of the ${tasksWord(results.length)} differs from its log\n`,
    );
    return;
  }
  io.stdout(
    `${differing.length} of ${tasksWord(results.length)} differ from their log; see one with: ofs verify ${differing[0]?.taskId ?? ""}\n`,
  );
}

function selectOptions(
  context: CliContext,
  factory: string | undefined,
  env: NodeJS.ProcessEnv,
): SelectOptions {
  const select: SelectOptions = {
    cwd: context.options.cwd ?? process.cwd(),
    env,
  };
  if (factory !== undefined) select.factory = factory;
  return select;
}

/**
 * For `--all`: the factory `--factory` or the current directory chooses, or none when the
 * current directory chooses none (then every registered factory is verified, as `ofs tasks` does).
 */
async function factoryOfAll(
  context: CliContext,
  opts: VerifyFlags,
  env: NodeJS.ProcessEnv,
): Promise<RegisteredFactory | undefined> {
  const select = selectOptions(context, opts.factory, env);
  if (opts.factory !== undefined) return selectFactory(select);
  try {
    return await selectFactory(select);
  } catch (error) {
    if (error instanceof RegistryError) return undefined;
    throw error;
  }
}

/**
 * Rebuilds each task from its events and compares the result with the tables the runtime reads.
 * It opens `$OFS_HOME` read-only and changes nothing, so it is not a human-only command.
 * Exit 0 when the two agree, 1 when they differ (the code `ofs validate` uses for an invalid
 * factory), 2 on a usage error.
 */
export async function verifyAction(
  context: CliContext,
  taskId: string | undefined,
  opts: VerifyFlags,
): Promise<void> {
  const { io } = context;
  const env = context.options.env ?? process.env;
  const home = openReadHome({ env });
  try {
    if (opts.all === true) {
      const factory = await factoryOfAll(context, opts, env);
      const results = verifyTasks(home, factory ? { factory } : {});
      if (opts.json)
        json(io, {
          verified: results.length,
          differing: results.filter((r) => !r.consistent).length,
          tasks: results,
        });
      else printAll(io, results, factory);
      context.setExitCode(
        results.every((r) => r.consistent) ? EXIT.ok : EXIT.failed,
      );
      return;
    }
    if (taskId === undefined) {
      io.stderr("error: ofs verify needs a task id, or --all\n");
      context.setExitCode(EXIT.usage);
      return;
    }
    // Without `--factory` a task id is looked up in every registered factory, and a ticket key in
    // the factory the current directory chooses (`taskIdOf`, decision D-key-2).
    const factory =
      opts.factory === undefined
        ? undefined
        : await selectFactory(selectOptions(context, opts.factory, env));
    const named =
      factory === undefined
        ? await taskIdOf(home, taskId, {
            cwd: context.options.cwd,
            env: context.options.env,
          })
        : taskId;
    const result = verifyTask(home, named, factory ? { factory } : {});
    if (opts.json) json(io, result);
    else printTask(io, result);
    context.setExitCode(result.consistent ? EXIT.ok : EXIT.failed);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    context.setExitCode(reportError(io, error));
  } finally {
    home.close();
  }
}
