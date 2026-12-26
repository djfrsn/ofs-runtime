/**
 * A person's commands for the runner of this machine, given from the page: start one, ask the one
 * that runs to end after its running steps (`drain`), or to quit at once (`stop`).
 *
 * **Start** launches `ofs start` as a process of its own, as a terminal would: detached, in a
 * session of its own, with no pipe to this server, its output appended to `$OFS_HOME/runner.log`.
 * It takes the home's lock itself, so it is the runner whatever becomes of this server, of the
 * request and of the page, and `ofs stop` in a terminal stops it. This server never becomes the
 * runner and runs no task. One runner per home is held by that lock alone (`machine.ts`): a second
 * process that is started loses it and exits, and this route answers only on what the lock says.
 *
 * **Drain** and **stop** write the request `ofs stop` writes, where the runner looks for it
 * (`runtime.db`), whoever started that runner and wherever. They do not wait for it to exit: a
 * running step can take an hour, and the page reads `GET /api/runner` meanwhile.
 */
import { spawn } from "node:child_process";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Acts, RunnerAct, RunnerActed } from "../../act.js";
import { openRuntime } from "../../../runtime/runtime.js";
import { readStopAsked } from "../../../runtime/stop-asked.js";
import { servedBy } from "../../../ui/server/api/runner.js";
import { ActRefused, pathless } from "./refused.js";

/** How this server starts a runner. */
export interface RunnerStart {
  /** This package's CLI entry. Default: `dist/cli/main.js` of this build. */
  entry?: string;
  /**
   * How long a started process may take to hold the home's lock. Default 20 s, and beside a runner
   * that is silent also the time that process gives it to report.
   */
  waitMs?: number;
}

/** The command that does the same from a terminal. */
const COMMANDS = {
  start: "ofs start",
  drain: "ofs stop",
  stop: "ofs stop --now",
} satisfies Record<RunnerAct, string>;

/** The runner's output when the page started it, in the home. */
const LOG = "runner.log";

const PERSON_ONLY = (name: string) =>
  `this control room acts as the delegate ${JSON.stringify(name)}, and starting and stopping the runner are a person's commands: run them in your own terminal`;

/** One start at a time for a home: a second click joins the first. */
const starting = new Map<string, Promise<RunnerActed>>();

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What was appended to the log from `from` on, its last 4000 characters at most. */
function saidSince(file: string, from: number): string {
  try {
    const length = Math.min(statSync(file).size - from, 4000);
    if (length <= 0) return "";
    const fd = openSync(file, "r");
    try {
      const text = Buffer.alloc(length);
      readSync(fd, text, 0, length, statSync(file).size - length);
      return text.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return "";
  }
}

type Runtime = ReturnType<typeof openRuntime>;

/** A started process gives a runner that is silent time to report before it says how it went. */
const lockWaitMs = (machine: Runtime["machine"]): number =>
  20_000 + (machine.runtimeProcess()?.silent === true ? machine.answerMs : 0);

/** Starts `ofs start` and answers once the lock says who the runner is. */
async function start(runtime: Runtime, how: RunnerStart): Promise<RunnerActed> {
  const { home, env, machine } = runtime;
  const file = join(home, LOG);
  let before = 0;
  try {
    before = statSync(file).size;
  } catch {
    // No log yet.
  }
  const waitMs = how.waitMs ?? lockWaitMs(machine);
  const out = openSync(file, "a");
  let exit: number | null | undefined;
  let pid: number | undefined;
  try {
    const child = spawn(
      process.execPath,
      [
        how.entry ??
          fileURLToPath(new URL("../../../cli/main.js", import.meta.url)),
        "start",
      ],
      {
        cwd: home,
        env,
        // A process group and a session of its own: Ctrl-C in this server's terminal, and the
        // end of this server, do not reach it.
        detached: true,
        stdio: ["ignore", out, out],
        windowsHide: true,
      },
    );
    child.once("error", () => {
      exit = null;
    });
    child.once("exit", (code) => {
      exit = code;
    });
    child.unref();
    ({ pid } = child);
  } finally {
    closeSync(out);
  }
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    const holder = machine.runtimeProcess();
    if (holder?.alive === true) {
      // Another process took the lock first, a terminal's or a second click's: it is the runner.
      return holder.pid === pid
        ? { act: "start", outcome: "started", pid }
        : { act: "start", outcome: "running", pid: holder.pid };
    }
    if (exit !== undefined) {
      const said = /^error: (.+)$/m.exec(saidSince(file, before))?.[1];
      throw new ActRefused(
        said === undefined ? 500 : 422,
        said === undefined
          ? `the runner could not be started (${exit === null ? "its process did not start" : `exit code ${exit}`}); $OFS_HOME/${LOG} has what it said`
          : pathless(said, home),
        COMMANDS.start,
      );
    }
    await pause(50);
  }
  throw new ActRefused(
    500,
    `a runner was started${pid === undefined ? "" : ` (pid ${pid})`} and has not taken up its work yet; $OFS_HOME/${LOG} has what it said`,
    COMMANDS.start,
  );
}

function startOnce(runtime: Runtime, how: RunnerStart): Promise<RunnerActed> {
  const { home, machine } = runtime;
  const holder = machine.runtimeProcess();
  if (holder?.alive === true) {
    if (readStopAsked(runtime.env) === undefined)
      return Promise.resolve({
        act: "start",
        outcome: "running",
        pid: holder.pid,
      });
    throw new ActRefused(
      409,
      servedBy(holder.pid, runtime.env)
        ? `the runner (pid ${holder.pid}) is stopping, and this control room is served by it and ends with it; start both again in a terminal with ofs start --serve`
        : `the runner (pid ${holder.pid}) is stopping; start one when it has stopped`,
      COMMANDS.start,
    );
  }
  const running = starting.get(home);
  if (running !== undefined) return running;
  const begun = start(runtime, how).finally(() => starting.delete(home));
  starting.set(home, begun);
  return begun;
}

/** Writes the request to stop where the runner looks, and says what came of asking. */
function ask(
  runtime: Runtime,
  act: "drain" | "stop",
  name: string,
): RunnerActed {
  runtime.machine.forgetReplaced();
  const asked = runtime.machine.askToStop(
    act === "stop" ? "now" : "after-steps",
    { kind: "person", name, via: "control-room" },
  );
  switch (asked.kind) {
    case "none":
    case "gone":
      return { act, outcome: "none" };
    case "asked":
      return { act, outcome: "asked", pid: asked.pid, steps: asked.steps };
    case "stalled":
      throw new ActRefused(
        409,
        `the runner (pid ${asked.pid}) does not answer: its process is there, but it has stopped reporting, so nothing was asked of it; when the machine was asleep try again in a minute, and end that process by hand if it hangs`,
        COMMANDS[act],
      );
    case "deaf":
      throw new ActRefused(
        409,
        `the runner (pid ${asked.pid}) runs a version that does not look for a request to stop; stop it this once with Ctrl-C in its terminal`,
        COMMANDS[act],
      );
  }
}

/** Gives the command `act` for the runner as `acts`, on the machine whose environment is `env`. */
export async function actOnRunner(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  act: RunnerAct,
  how: RunnerStart = {},
): Promise<RunnerActed> {
  const command = COMMANDS[act];
  if (acts.kind === "none") throw new ActRefused(403, acts.reason, command);
  if (acts.kind === "delegate")
    throw new ActRefused(403, PERSON_ONLY(acts.name), command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    if (act !== "start") return ask(runtime, act, acts.name);
    // An invalid machine config is refused here, in its own words: no runner could start with it.
    try {
      runtime.config();
    } catch (error) {
      throw new ActRefused(
        422,
        pathless(
          error instanceof Error ? error.message : String(error),
          runtime.home,
        ),
        command,
      );
    }
    return await startOnce(runtime, how);
  } catch (error) {
    if (error instanceof ActRefused) throw error;
    throw new ActRefused(
      500,
      `the runner could not be ${act === "start" ? "started" : "asked to stop"}; the command says why in a terminal`,
      command,
    );
  } finally {
    await runtime.close();
  }
}
