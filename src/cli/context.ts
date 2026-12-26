import type { Command } from "commander";
import type { PluginLimits } from "../plugins/connection.js";
import type { Supervision } from "./actions/supervise.js";
import type { DeliveryRule } from "../plugins/extension-store.js";
import type { RunnerBuild } from "../runtime/handover.js";
import type { RuntimeOptions } from "../runtime/runtime.js";

export interface CliIO {
  stdout(text: string): void;
  stderr(text: string): void;
  /** Aborted once nobody reads standard output any more; absent for a caller that always does. */
  closed?: AbortSignal;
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
  /** The width of the terminal, in characters. Default: `process.stdout.columns`, which only a terminal has. */
  columns?: number;
  /** How `ofs start --serve` starts and restarts the control room's process (tests: a built entry, short waits). */
  serve?: Supervision;
  /** What this build says it is to a runner that is alive (tests: another build). */
  build?: RunnerBuild;
  /** The deadlines and sizes a plugin is held to. Default `PLUGIN_LIMITS`. */
  pluginLimits?: PluginLimits;
  /** How deliveries to plugins are bounded and retried. Default `DELIVERY_RULE`. */
  deliveryRule?: DeliveryRule;
}

/** The runtime options of one invocation: `runtime`, with `env` and `cwd` when they are set. */
export function invocationRuntimeOptions(options: CliOptions): RuntimeOptions {
  const out: RuntimeOptions = { ...options.runtime };
  if (options.env) out.env = options.env;
  if (options.cwd) out.cwd = options.cwd;
  return out;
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
