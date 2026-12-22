/**
 * Starting a runtime process for tasks queued through MCP: when no `ofs start` process is alive
 * and the machine config allows it (`mcp.autoStart`, default true), a detached
 * `ofs start --drain` is spawned with the same Node binary. It runs the queued tasks and exits
 * when nothing is runnable. It shares no stdio with the MCP server and is not waited for.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NESTED_SESSION_MARKERS } from "../harness/env.js";
import { runtimeProcessAlive } from "../runtime/api.js";
import type { Runtime } from "../runtime/runtime.js";

export interface SpawnRequest {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

/** Starts a detached process; returns its pid when known. Tests inject a fake. */
export type SpawnDetached = (request: SpawnRequest) => { pid?: number };

/** The real spawn: detached, no stdio, not referenced by this process's event loop. */
export const spawnDetached: SpawnDetached = (request) => {
  const child = spawn(request.command, request.args, {
    cwd: request.cwd,
    env: request.env,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", (error) =>
    process.stderr.write(
      `ofs mcp: could not start the runner: ${error.message}\n`,
    ),
  );
  child.unref();
  return child.pid !== undefined ? { pid: child.pid } : {};
};

/** This package's CLI entry (`dist/cli/main.js` in the built package). */
function defaultCliEntry(): string {
  return fileURLToPath(new URL("../cli/main.js", import.meta.url));
}

export type RuntimeProcessState =
  /** An `ofs start` process was already alive; it picks the task up. */
  | "already_running"
  /** This call started `ofs start --drain`. */
  | "started"
  /** None is alive and auto-start is off in the machine config: the user runs `ofs start`. */
  | "not_running";

/** What `start_task` says happens next with the task it queued. */
export function nextStep(state: RuntimeProcessState): string {
  switch (state) {
    case "already_running":
      return "A runner (ofs start) is running and will pick the task up. Check on it later with get_task; it may stop at a gate the human answers.";
    case "started":
      return "No runner was running, so one was started in the background (ofs start --drain); it runs the task and exits when nothing is left. Check on it later with get_task; it may stop at a gate the human answers.";
    case "not_running":
      return "The task is queued, but no runner is running and auto-start is off in the machine config (mcp.autoStart). Tell the user to run `ofs start` (or `ofs resume <task>`) in their own terminal.";
  }
}

export interface AutoStartOptions {
  spawn?: SpawnDetached;
  cliEntry?: string;
  /** Node binary. Default `process.execPath`. */
  nodePath?: string;
}

/** Whether a runtime process will pick up queued tasks, and the pid of one this call started. */
interface RuntimeProcessCheck {
  state: RuntimeProcessState;
  pid?: number;
}

/** Makes sure a runtime process will pick up queued tasks, as far as the machine config allows. */
export function ensureRuntimeProcess(
  runtime: Runtime,
  options: AutoStartOptions = {},
): RuntimeProcessCheck {
  if (runtimeProcessAlive(runtime)) return { state: "already_running" };
  if (!runtime.config().mcp.autoStart) return { state: "not_running" };
  mkdirSync(runtime.home, { recursive: true });
  // The server usually runs under a coding agent's session: the runtime process is not part of
  // it, so it does not inherit the session's markers (agents it starts drop them too).
  const env: NodeJS.ProcessEnv = { ...runtime.env };
  for (const name of NESTED_SESSION_MARKERS) delete env[name];
  const started = (options.spawn ?? spawnDetached)({
    command: options.nodePath ?? process.execPath,
    args: [options.cliEntry ?? defaultCliEntry(), "start", "--drain"],
    cwd: runtime.home,
    env,
  });
  return started.pid !== undefined
    ? { state: "started", pid: started.pid }
    : { state: "started" };
}
