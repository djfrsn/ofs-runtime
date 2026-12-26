/**
 * The runner's side of `ofs start --serve`: the control room's server runs in a child process
 * that the runner starts, watches and starts again. Nothing of the server is loaded here, so an
 * error in it, or its end, cannot reach the runner or a task; and the rule that the server cannot
 * act (`test/ui/imports.test.ts`) is a process boundary as well: the child holds no runner.
 *
 * The child is this package's own command (`ofs control-room`, `control-room.ts`). It is stopped
 * by closing its standard input, which also closes when the runner dies, so no server outlives
 * its runner and holds the port.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  type ControlRoomState,
  removeControlRoomState,
  writeControlRoomState,
} from "../../runtime/control-room-state.js";
import { sleep } from "../../runtime/sleep.js";

/**
 * What the runner tells the server's process of a checked plan (`ServePlan` of `serve.ts`). Written
 * out here so that this file, which the runner and every command's context load, names nothing of
 * the server: the import graph from them reaches none of its code, its acting folder included.
 */
interface Served {
  port: number;
  host?: string;
  readOnly?: boolean;
}

/** How the child is started and how long the runner waits before it starts it again. */
export interface Supervision {
  /** This package's CLI entry. Default: `dist/cli/main.js` of this build. */
  entry?: string;
  /** The wait before the first restart; it doubles with every restart that follows a failure. */
  firstMs?: number;
  /** The longest wait. A server that stayed up this long starts the waits over. */
  capMs?: number;
}

export interface Supervised {
  url: string;
  /** How often the server was started again. */
  restarts(): number;
  /** Stops the server and waits until its process is gone. */
  close(): Promise<void>;
}

/** How long a server that was asked to stop may take before it is killed. */
const STOP_GRACE_MS = 5000;

/** One start of the child. */
interface Run {
  /** Its process; none when it could not be started at all. */
  child?: ChildProcess;
  /** The address it printed once it listened; never settles when it ended before. */
  ready: Promise<string>;
  /** Why it ended. */
  ended: Promise<string>;
}

/** Why a child ended: its own error line, else an uncaught error's first line, else its exit. */
function reasonOf(
  stderr: string,
  code: number | null,
  signal: NodeJS.Signals | null,
): string {
  const said =
    /^error: (.+)$/m.exec(stderr)?.[1] ?? /^\w*Error: .+$/m.exec(stderr)?.[0];
  if (said !== undefined) return said.slice(0, 300);
  return signal === null ? `exit code ${code}` : `ended by ${signal}`;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const seconds = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${Math.round(ms / 100) / 10} s`;

class Supervisor {
  private readonly env: NodeJS.ProcessEnv;
  private readonly log: (line: string) => void;
  private readonly entry: string;
  private readonly firstMs: number;
  private readonly capMs: number;
  private readonly host: string | undefined;
  private readonly readOnly: boolean;
  private port: number;
  private url = "";
  private run: Run | undefined;
  private closing = false;
  private count = 0;
  private last: { reason: string; at: string } | undefined;
  private pause: ReturnType<typeof sleep> | undefined;

  constructor(
    plan: Served,
    env: NodeJS.ProcessEnv,
    log: (line: string) => void,
    how: Supervision,
  ) {
    this.env = env;
    this.log = log;
    this.entry =
      how.entry ?? fileURLToPath(new URL("../main.js", import.meta.url));
    this.firstMs = how.firstMs ?? 1000;
    this.capMs = how.capMs ?? 30_000;
    this.host = plan.host;
    this.port = plan.port;
    this.readOnly = plan.readOnly === true;
  }

  /** Starts the child. Never throws: one that cannot be started is a run that has ended. */
  private spawnOnce(): Run {
    try {
      return this.spawned();
    } catch (error) {
      return {
        ready: new Promise<string>(() => undefined),
        ended: Promise.resolve(messageOf(error)),
      };
    }
  }

  private spawned(): Run {
    const child = spawn(
      process.execPath,
      [
        this.entry,
        "control-room",
        "--port",
        String(this.port),
        ...(this.host === undefined ? [] : ["--host", this.host]),
        ...(this.readOnly ? ["--read-only"] : []),
      ],
      { env: this.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    let out = "";
    let err = "";
    const ready = new Promise<string>((listening) => {
      child.stdout?.on("data", (text: Buffer) => {
        // Its address is the first thing it prints; nothing of what follows is kept.
        if (out.length > 4000) return;
        out += text.toString();
        const url = /^control room: (\S+)$/m.exec(out)?.[1];
        if (url !== undefined) listening(url);
      });
    });
    child.stderr?.on("data", (text: Buffer) => {
      err = (err + text.toString()).slice(-4000);
    });
    // The runner may be gone from the pipe's other end first; that is no error of this process.
    child.stdin?.on("error", () => undefined);
    const ended = new Promise<string>((gone) => {
      child.once("error", (error) => gone(error.message));
      child.once("close", (code, signal) => gone(reasonOf(err, code, signal)));
    });
    return { child, ready, ended };
  }

  /** Says a line on the runner's output. Never throws. */
  private say(line: string): void {
    try {
      this.log(line);
    } catch {
      // The runner's output is closed; its work does not depend on this line.
    }
  }

  /**
   * Writes what `ofs doctor` reads. Never throws: a home that cannot be written to costs the
   * doctor its line, not the runner its tasks.
   */
  private record(state: ControlRoomState["state"]): void {
    const pid = this.run?.child?.pid;
    try {
      writeControlRoomState(this.env, {
        runnerPid: process.pid,
        ...(state === "serving" && pid !== undefined && { pid }),
        url: this.url,
        state,
        ...(this.readOnly && { readOnly: true }),
        restarts: this.count,
        ...(this.last && {
          lastReason: this.last.reason,
          lastStoppedAt: this.last.at,
        }),
      });
    } catch (error) {
      this.say(
        `control room: its state for ofs doctor could not be written (${messageOf(error)})`,
      );
    }
  }

  /** The first start: its address, or the reason it could not start. */
  async start(): Promise<string> {
    const run = this.spawnOnce();
    this.run = run;
    const url = await Promise.race([
      run.ready,
      run.ended.then((reason) => {
        throw new Error(reason);
      }),
    ]);
    this.url = url;
    // A port the server chose for itself is the one it is started on again.
    this.port = Number(new URL(url).port);
    this.record("serving");
    void this.watch(run, Date.now());
    return url;
  }

  /**
   * Starts the server again whenever it ends, for as long as the runner lives. Nothing in it
   * throws (`spawnOnce`, `record` and `say` do not), so it cannot end the runner's process.
   */
  private async watch(first: Run, since: number): Promise<void> {
    let run = first;
    // When the running server began to serve; one that never did has not earned a short wait.
    let served: number | undefined = since;
    let delay = this.firstMs;
    while (!this.closing) {
      const reason = await run.ended;
      if (this.closing) return;
      if (served !== undefined && Date.now() - served >= this.capMs)
        delay = this.firstMs;
      this.count += 1;
      this.last = { reason, at: new Date().toISOString() };
      this.record("restarting");
      this.say(
        `control room stopped (${reason}); the runner goes on, and starts it again in ${seconds(delay)} (restart ${this.count})`,
      );
      this.pause = sleep(delay);
      await this.pause.done;
      if (this.closing) return;
      delay = Math.min(delay * 2, this.capMs);
      run = this.spawnOnce();
      this.run = run;
      served = undefined;
      const count = this.count;
      void run.ready.then(() => {
        served = Date.now();
        if (this.closing) return;
        this.record("serving");
        this.say(`control room: ${this.url} (back after restart ${count})`);
      });
    }
  }

  restarts(): number {
    return this.count;
  }

  async close(): Promise<void> {
    this.closing = true;
    this.pause?.wake();
    const run = this.run;
    const child = run?.child;
    if (run !== undefined && child !== undefined) {
      child.stdin?.end();
      const grace = sleep(STOP_GRACE_MS);
      await Promise.race([run.ended, grace.done]);
      grace.wake();
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      await run.ended;
    }
    try {
      removeControlRoomState(this.env);
    } catch {
      // What is left is read as nothing once this runner is gone.
    }
  }
}

/** Starts the control room's server as a child and keeps it running; rejects when it cannot start at all. */
export async function superviseControlRoom(
  plan: Served,
  options: {
    env: NodeJS.ProcessEnv;
    log: (line: string) => void;
    supervision?: Supervision | undefined;
  },
): Promise<Supervised> {
  const supervisor = new Supervisor(
    plan,
    options.env,
    options.log,
    options.supervision ?? {},
  );
  try {
    const url = await supervisor.start();
    return {
      url,
      restarts: () => supervisor.restarts(),
      close: () => supervisor.close(),
    };
  } catch (error) {
    await supervisor.close();
    throw error;
  }
}
