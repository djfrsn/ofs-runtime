import type { Command } from 'commander';

export interface CliIO {
  stdout(text: string): void;
  stderr(text: string): void;
}

export interface CliContext {
  io: CliIO;
  /** Sets the process exit code for this invocation. */
  setExitCode(code: number): void;
}

/** One CLI command. Each lives in `src/cli/commands/<name>.ts` and is listed in `commands/index.ts`. */
export interface CliCommand {
  register(program: Command, context: CliContext): void;
}
