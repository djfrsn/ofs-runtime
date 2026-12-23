import type { ExecFlags } from "../actions/exec.js";
import type { PoolFlags } from "../actions/pool.js";
import type { CliCommand } from "../context.js";

/** `ofs pool [--history] [--json]`: the machine's work pool. */
export const poolCommand: CliCommand = {
  register(program, context) {
    program
      .command("pool")
      .description(
        "Show the machine's work pool: who holds work units, who waits, and what was measured",
      )
      .option("--history", "also the commands the pool measured")
      .option("--json", "print as JSON")
      .action(async (opts: PoolFlags) => {
        const { poolAction } = await import("../actions/pool.js");
        poolAction(context, opts);
      });
  },
};

/** `ofs exec [--weight <n|all>] [--name <label>] -- <command…>`: a command under the work pool. */
export const execCommand: CliCommand = {
  register(program, context) {
    // The command's environment is the one `ofs` was started with: the home's env file, which
    // `ofs` reads for itself before an action runs, is not handed on to it.
    const started = { ...(context.options.env ?? process.env) };
    program
      .command("exec")
      .description(
        "Run a command when the machine's work pool has room for it (tests, builds)",
      )
      .option(
        "--weight <units>",
        "work units the command takes: a whole number, or all (default 1, then what it measured)",
      )
      .option("--name <label>", "what `ofs pool` calls the command")
      .argument("<command...>", "the command and its arguments, after --")
      .action(async (words: string[], opts: ExecFlags) => {
        const { execAction } = await import("../actions/exec.js");
        await execAction(context, opts, { words, env: started });
      });
  },
};
