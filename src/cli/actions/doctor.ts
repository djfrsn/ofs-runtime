/** The work of `ofs doctor`; `src/cli/commands/doctor.ts` declares the command. */
import { checkConfigured, checkMachine } from "../../doctor/checks.js";
import type { DoctorCheck, DoctorHost } from "../../doctor/types.js";
import { commandEnvNames } from "../../exec/command-env.js";
import {
  FactoryNotRunnableError,
  type Runtime,
} from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/** The flags of `ofs doctor`, as commander hands them over. */
export interface DoctorFlags {
  json?: boolean;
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

function printChecks(
  io: CliIO,
  checks: readonly DoctorCheck[],
  failed: boolean,
): void {
  for (const c of checks)
    io.stdout(`${c.status.padEnd(4)}  ${c.check}: ${c.detail}\n`);
  io.stdout(failed ? "some checks failed\n" : "all checks passed\n");
}

/**
 * The names a command the runtime runs for a factory (a check, a gate's `openIf`, a proof) would be given
 * on this machine. Names only, never a value: a tool that needs a variable it does not find is
 * then one list away from the reason. Pass more with `commands.env.pass` (docs/config.md).
 */
function printCommandEnv(io: CliIO, names: readonly string[]): void {
  io.stdout("\ncommand environment\n");
  io.stdout(
    "      the names a check, an openIf command or a proof command gets here (values are never shown or logged):\n",
  );
  io.stdout(`      ${names.join(", ")}\n`);
  io.stdout(
    "      OFS_TASK_ID, OFS_STAGE and the task's OFS_TASK_BASE are added per command; everything else is left out.\n",
  );
  io.stdout(
    "      a proof command also gets its own OFS_* variables (docs/proof.md) and never the agents' model credentials.\n",
  );
}

/** The work of `ofs doctor`: checks this machine without sending a prompt to any model. */
export function doctorAction(
  context: CliContext,
  opts: DoctorFlags,
): Promise<void> {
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
        commandEnv,
      });
    else {
      printChecks(context.io, checks, failed);
      printCommandEnv(context.io, commandEnv);
    }
    return failed ? EXIT.failed : EXIT.ok;
  });
}
