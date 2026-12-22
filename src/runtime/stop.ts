/**
 * Both ends of `ofs stop`. The request is written where the runtime process looks (`runtime.db`,
 * `machine.ts`), so it arrives on every platform: the process watches for it (`watchStop`), and
 * the command waits until that process is gone (`stopRuntimeProcess`).
 */
import { pidAlive, type StopHow } from "./machine.js";
import type { Runtime } from "./runtime.js";
import { sleep } from "./sleep.js";

/** `1 running step`, `2 running steps`. */
export function stepCount(steps: number): string {
  return `${steps} running step${steps === 1 ? "" : "s"}`;
}

/** What ends the work of the runtime process: `stop` starts no new step, `quit` stops the work in flight. */
interface StopWatch {
  stop: AbortSignal;
  quit: AbortSignal;
  /** Ends the watch. */
  end(): void;
}

interface StopWatchAsk {
  /** What was asked of this process so far. */
  asked: () => StopHow | undefined;
  /** The caller's own signal (Ctrl-C): the same as a request to stop. */
  signal: AbortSignal | undefined;
  everyMs: number;
  onAsked: (how: StopHow) => void;
}

/** Looks for the request on a timer of its own: it is seen while the loop waits for a step too. */
export function watchStop(ask: StopWatchAsk): StopWatch {
  const stop = new AbortController();
  const quit = new AbortController();
  let seen: StopHow | undefined;
  const timer = setInterval(() => {
    const how = ask.asked();
    if (how === undefined || how === seen) return;
    seen = how;
    ask.onAsked(how);
    stop.abort();
    if (how === "now")
      quit.abort(new Error("the runtime process was asked to quit at once"));
  }, ask.everyMs);
  return {
    stop: ask.signal ? AbortSignal.any([ask.signal, stop.signal]) : stop.signal,
    quit: quit.signal,
    end: () => clearInterval(timer),
  };
}

/** Settles when `signal` is aborted. */
export function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

/** A runtime process that was asked to stop, and how many steps it ran then. */
interface Asked {
  pid: number;
  steps: number;
}

interface StopRuntimeOptions {
  /** Quit at once, without waiting for the running steps. */
  now: boolean;
  /** Called once the request is written, before the wait. */
  onAsked: (asked: Asked) => void;
}

export type StopResult =
  /** There was none. */
  | { kind: "none" }
  /** A process that is gone had left its lock behind. */
  | { kind: "gone"; pid: number }
  /** It runs a version that does not look for the request: nothing was asked. */
  | { kind: "deaf"; pid: number }
  /** It was asked, but its heartbeat stopped, or it gave up its lock and does not exit. */
  | { kind: "silent"; pid: number }
  /** It exited after its running steps; `died` when it was gone before it gave up its lock. */
  | (Asked & { kind: "stopped"; ms: number; died: boolean })
  /** It quit at once. */
  | (Asked & { kind: "quit"; ms: number });

/** Asks the runtime process of this home to stop, and waits until it has exited. */
export async function stopRuntimeProcess(
  runtime: Runtime,
  options: StopRuntimeOptions,
): Promise<StopResult> {
  const { machine, pollMs } = runtime;
  const asked = machine.askToStop(options.now ? "now" : "after-steps");
  if (asked.kind !== "asked") return asked;
  const { pid, owner, steps } = asked;
  options.onAsked({ pid, steps });
  const began = Date.now();
  // Counted in looks, not in time: after a machine slept the heartbeat is old for a moment.
  const patience = Math.ceil(machine.staleMs / pollMs);
  let quietLooks = 0;
  while (quietLooks <= patience) {
    const at = machine.stopProgress(owner);
    // A runtime in this same process (an embedder) is gone with its lock.
    const exited = pid === process.pid || !pidAlive(pid);
    if (at === "dead" || (at === "released" && exited)) {
      const ms = Date.now() - began;
      return options.now
        ? { kind: "quit", pid, steps, ms }
        : { kind: "stopped", pid, steps, ms, died: at === "dead" };
    }
    quietLooks = at === "running" ? 0 : quietLooks + 1;
    await sleep(pollMs).done;
  }
  return { kind: "silent", pid };
}
