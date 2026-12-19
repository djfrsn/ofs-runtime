import type { Command } from "commander";
import type { RuntimeOptions } from "../runtime/runtime.js";

export interface CliIO {
  stdout(text: string): void;
  stderr(text: string): void;
}

/** What an in-process caller (tests) can set for one CLI invocation. */
export interface CliOptions {
  /** Environment (`OFS_HOME`, and the parent environment of agents). Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Current directory for factory selection. Default `process.cwd()`. */
  cwd?: string;
  /** Runtime options (tests inject the fake agent's driver factory and short timings here). */
  runtime?: Omit<RuntimeOptions, "env" | "cwd">;
  /** Whether standard input is an interactive terminal. Default: `process.stdin.isTTY`. */
  interactive?: boolean;
}

export interface CliContext {
  io: CliIO;
  /** Sets the process exit code for this invocation. */
  setExitCode(code: number): void;
  options: CliOptions;
}

/** One CLI command. Each lives in `src/cli/commands/<name>.ts` and is listed in `commands/index.ts`. */
export interface CliCommand {
  register(program: Command, context: CliContext): void;
}
