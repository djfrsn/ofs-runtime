/** The work of `ofs stop` and `ofs restart`; `src/cli/commands/start.ts` declares them. */
import { controlRoomGone } from "../../runtime/control-room-state.js";
import { AGENT_SESSION_MARKER } from "../../harness/env.js";
import type { Runtime } from "../../runtime/runtime.js";
import {
  stepCount,
  stopRuntimeProcess,
  type StopResult,
} from "../../runtime/stop.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";
import { servePlan, startAction, type StartFlags } from "./start.js";

export interface StopFlags {
  now?: boolean;
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** What the next start does about steps that were cut (docs/cli.md, `ofs stop --now`). */
const CUT_STEPS =
  "at the next start each task goes on from its last committed step: a turn, check or setup step that was cut runs again, a command stage that was cut fails its task until ofs retry, and a finally step that was cut is not run again";

/** How the stop ended, on one line. */
function sentence(result: StopResult): string {
  switch (result.kind) {
    case "none":
      return "no runner is running on this OFS_HOME";
    case "gone":
      return `the runner (pid ${result.pid}) is gone, and only its old heartbeat was left`;
    case "stalled":
      return `process ${result.pid}, recorded as the runner, still runs, but its heartbeat stopped, so nothing was asked of it; when the machine was asleep try again in a minute, end the process by hand if it hangs, and if it is another program by now, ofs start takes over`;
    case "deaf":
      return `the runner (pid ${result.pid}) runs a version that does not know ofs stop; stop it this once with Ctrl-C in its terminal`;
    case "silent":
      return `the runner (pid ${result.pid}) was asked to stop, but it no longer answers and has not exited; look at that process, and end it by hand if it hangs`;
    case "quit":
      return result.overtaken
        ? `the runner (pid ${result.pid}) quit at once: after ${duration(result.ms)} an ofs stop --now overtook this wait for ${stepCount(result.steps)}; ${CUT_STEPS}`
        : `the runner (pid ${result.pid}) quit in ${duration(result.ms)} without waiting for ${stepCount(result.steps)}; ${CUT_STEPS}`;
    case "stopped":
      return result.died
        ? `the runner (pid ${result.pid}) died while ${stepCount(result.steps)} had to end (waited ${duration(result.ms)}); ${CUT_STEPS}`
        : `the runner (pid ${result.pid}) stopped: waited ${duration(result.ms)} for ${stepCount(result.steps)}`;
  }
}

/** Stops the runtime process and says how it went. True when none is left. */
async function stop(
  io: CliIO,
  runtime: Runtime,
  now: boolean,
): Promise<boolean> {
  const result = await stopRuntimeProcess(runtime, {
    now,
    onAsked: ({ pid, steps }) => {
      if (!now)
        io.stdout(
          `stopping the runner (pid ${pid}): waiting for ${stepCount(steps)} to end\n`,
        );
    },
  });
  const stopped = !["stalled", "deaf", "silent"].includes(result.kind);
  if (stopped) io.stdout(`${sentence(result)}\n`);
  else io.stderr(`error: ${sentence(result)}\n`);
  return stopped;
}

/**
 * An agent the runtime started may not stop it: the stop would wait for that agent's own turn,
 * and the turn for the stop.
 */
function refusedInAgent({ io, options, setExitCode }: CliContext): boolean {
  if (!(options.env ?? process.env)[AGENT_SESSION_MARKER]) return false;
  io.stderr(
    `error: an agent of a running task cannot stop or restart the runner that runs it (${AGENT_SESSION_MARKER} is set); say in your result that a restart is needed\n`,
  );
  setExitCode(EXIT.usage);
  return true;
}

export async function stopAction(
  context: CliContext,
  opts: StopFlags,
): Promise<void> {
  if (refusedInAgent(context)) return;
  await withRuntime(context, async (runtime) =>
    (await stop(context.io, runtime, opts.now === true))
      ? EXIT.ok
      : EXIT.failed,
  );
}

export async function restartAction(
  context: CliContext,
  opts: StartFlags,
): Promise<void> {
  if (refusedInAgent(context)) return;
  // A --serve that is refused is refused while the old process still runs.
  if ((await servePlan(context, opts)) === null) return;
  let stopped = false;
  await withRuntime(context, async (runtime) => {
    // An invalid config is refused while the old process still runs: a new one could not start.
    runtime.config();
    stopped = await stop(context.io, runtime, false);
    if (!stopped) context.io.stderr("nothing was started\n");
    return stopped ? EXIT.ok : EXIT.failed;
  });
  if (!stopped) return;
  // The old runner stops its server after itself: its port is free once its state is gone.
  if (opts.serve === true)
    await controlRoomGone(context.options.env ?? process.env);
  await startAction(context, opts);
}
