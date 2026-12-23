import { readFileSync } from "node:fs";
import { Command, CommanderError } from "commander";
import { isObject, isString } from "../load/json.js";
import { commands } from "./commands/index.js";
import type { CliIO, CliOptions } from "./context.js";
import { EXIT } from "./exit.js";

/**
 * The version in `package.json`, narrowed by the repository's own JSON guards and not by a schema
 * library: `ofs --version` is the shortest run there is, and loading zod for one string was most
 * of it (decision 371).
 */
function packageVersion(): string {
  try {
    const pkg: unknown = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    );
    if (isObject(pkg) && isString(pkg["version"])) return pkg["version"];
  } catch {
    // fall through
  }
  return "0.0.0";
}

const processIO: CliIO = {
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
};

/**
 * Runs the CLI with `argv` (without the node and script entries) and returns the exit code:
 * 0 success (a task completed or waits at a gate), 1 a task or check failed, 2 usage or configuration error.
 */
export async function runCli(
  argv: readonly string[],
  io: CliIO = processIO,
  options: CliOptions = {},
): Promise<number> {
  let exitCode = 0;
  const program = new Command("ofs")
    .description("Runtime for the Open Factory Spec (OFS) v0.2.0")
    .version(packageVersion())
    // An option after a command name belongs to that command, so `ofs document <task> <name>
    // --version 2` names a version of the document and not the runtime's own `--version`
    // (decision 267). `ofs --version` and `ofs --help` still come before any command.
    .enablePositionalOptions()
    .exitOverride()
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr });
  // The home's env file (`$OFS_HOME/.env`, docs/config.md) is under the environment of every
  // command that runs; `--version` and `--help` run none and load nothing for it.
  const invocation: CliOptions = { ...options };
  program.hook("preAction", async () => {
    const { withEnvFile } = await import("../exec/home.js");
    // Into `process.env` itself when that is the environment: what reads it later, and every
    // process started from here, sees the file as if its lines had been exported in the shell.
    if (invocation.env === undefined)
      Object.assign(process.env, withEnvFile(process.env));
    else invocation.env = withEnvFile(invocation.env);
  });
  for (const command of commands) {
    command.register(program, {
      io,
      setExitCode: (code) => void (exitCode = code),
      options: invocation,
    });
  }
  try {
    await program.parseAsync([...argv], { from: "user" });
  } catch (err) {
    if (err instanceof CommanderError)
      return err.exitCode === 0 ? EXIT.ok : EXIT.usage;
    throw err;
  }
  return exitCode;
}
