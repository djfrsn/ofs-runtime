/**
 * Both ends of `ofs stop`. The request is written where the runner looks (`runtime.db`,
 * `machine.ts`), so it arrives on every platform: the process watches for it (`watchStop`), and
 * the command waits until that process is gone (`stopRuntimeProcess`).
 */
import type { Actor } from "../exec/actor.js";
import { commandActor } from "./actor.js";
import { pidAlive, type StopHow } from "./machine.js";
import type { Runtime } from "./runtime.js";
import { sleep } from "./sleep.js";

/** `1 running step`, `2 running steps`. */
export function stepCount(steps: number): string {
  return `${steps} running step${steps === 1 ? "" : "s"}`;
}

/**
 * The longest pause between two looks, at each end of `ofs stop`: a person waits for both, and a
 * look reads one row. What a runner does while nobody waits keeps the runtime's own pause.
 */
const LOOK_MS = 100;

/** What ends the work of the runner: `stop` starts no new step, `quit` stops the work in flight. */
interface StopWatch {
  stop: AbortSignal;
  quit: AbortSignal;
  /** Reads the request now: one written before a step starts is seen before that step. */
  look(): void;
  /** Who asked (`ofs stop`); undefined for the caller's own signal, and when nobody has. */
  stoppedBy(): Actor | undefined;
  /** Ends the watch. */
  end(): void;
}

interface StopWatchAsk {
  /** What was asked of this process so far. */
  asked: () => StopHow | undefined;
  /** Who asked it, when the request says so. */
  askedBy: () => Actor | undefined;
  /** The caller's own signal (Ctrl-C): the same as a request to stop. */
  signal: AbortSignal | undefined;
  /** The runtime's pause between two looks; the request is looked for at least every `LOOK_MS`. */
  everyMs: number;
  onAsked: (how: StopHow) => void;
}

/**
 * Looks for the request on a timer of its own, so it is seen while the loop waits for a step too,
 * and whenever `look` is called.
 */
export function watchStop(ask: StopWatchAsk): StopWatch {
  const stop = new AbortController();
  const quit = new AbortController();
  let seen: StopHow | undefined;
  let by: Actor | undefined;
  const look = () => {
    const how = ask.asked();
    if (how === undefined || how === seen) return;
    seen = how;
    by = ask.askedBy();
    ask.onAsked(how);
    stop.abort();
    if (how === "now") quit.abort();
  };
  const timer = setInterval(look, Math.min(ask.everyMs, LOOK_MS));
  return {
    stop: ask.signal ? AbortSignal.any([ask.signal, stop.signal]) : stop.signal,
    quit: quit.signal,
    look,
    stoppedBy: () => by,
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

/** A runner that was asked to stop, and how many steps it ran then. */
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
  /** A process with its id runs, but its heartbeat had stopped: nothing was asked. */
  | { kind: "stalled"; pid: number }
  /** It runs a version that does not look for the request: nothing was asked. */
  | { kind: "deaf"; pid: number }
  /** It was asked, but its heartbeat stopped, or it gave up its lock and does not exit. */
  | { kind: "silent"; pid: number }
  /** It exited after its running steps; `died` when it was gone before it gave up its lock. */
  | (Asked & { kind: "stopped"; ms: number; died: boolean })
  /** It quit at once; `overtaken` when this call waited and another one asked for that. */
  | (Asked & { kind: "quit"; ms: number; overtaken: boolean });

/** Asks the runner of this home to stop, and waits until it has exited. */
export async function stopRuntimeProcess(
  runtime: Runtime,
  options: StopRuntimeOptions,
): Promise<StopResult> {
  const { machine } = runtime;
  const everyMs = Math.min(runtime.pollMs, LOOK_MS);
  const asked = machine.askToStop(
    options.now ? "now" : "after-steps",
    commandActor(runtime),
  );
  if (asked.kind !== "asked") return asked;
  const { pid, steps } = asked;
  const waited = [{ pid, owner: asked.owner }, ...asked.others];
  options.onAsked({ pid, steps });
  const began = Date.now();
  // Counted in looks, not in time: after a machine slept the heartbeat is old for a moment.
  const patience = Math.ceil(machine.staleMs / everyMs);
  let quietLooks = 0;
  let quit = options.now;
  let died = false;
  while (quietLooks <= patience) {
    const left = waited.filter((one) => {
      const at = machine.stopProgress(one.owner);
      // Kept once seen: the next runner drops the request.
      quit ||= machine.stopAsked(one.owner) === "now";
      died ||= at === "dead";
      // A runtime in this same process (an embedder) is gone with its lock.
      const exited = one.pid === process.pid || !pidAlive(one.pid);
      return at !== "dead" && !(at === "released" && exited);
    });
    if (left.length === 0) {
      const ms = Date.now() - began;
      return quit
        ? { kind: "quit", pid, steps, ms, overtaken: !options.now }
        : { kind: "stopped", pid, steps, ms, died };
    }
    const runs = left.some(
      ({ owner }) => machine.stopProgress(owner) === "running",
    );
    quietLooks = runs ? 0 : quietLooks + 1;
    await sleep(everyMs).done;
  }
  return { kind: "silent", pid };
}
