import { spawn } from "node:child_process";

export interface CommandResult {
  /** Exit code, or null when the process was killed (timeout, signal, failure to start). */
  exitCode: number | null;
  timedOut: boolean;
  /** Combined stdout and stderr, truncated to the last `maxOutput` characters. */
  output: string;
}

export interface CommandOptions {
  cwd: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  /** Keep at most this many characters of output (the tail). Default 16000. */
  maxOutput?: number;
}

/**
 * Runs a shell command asynchronously (never blocks the event loop, so leases keep their
 * heartbeat and other tasks keep running). Only the exit code decides success.
 */
export function runCommand(
  command: string,
  options: CommandOptions,
): Promise<CommandResult> {
  const maxOutput = options.maxOutput ?? 16_000;
  return new Promise((resolve) => {
    let output = "";
    let timedOut = false;
    let settled = false;
    const append = (chunk: Buffer): void => {
      output += chunk.toString("utf8");
      if (output.length > maxOutput * 2) output = output.slice(-maxOutput);
    };
    const posix = process.platform !== "win32";
    const child = spawn(command, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: true,
      detached: posix,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, timedOut, output: output.slice(-maxOutput) });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (posix && child.pid !== undefined)
          process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // already gone
      }
    }, options.timeoutMs);
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => {
      output += `\n${error.message}`;
      finish(null);
    });
    child.on("close", (code) => finish(timedOut ? null : code));
  });
}
