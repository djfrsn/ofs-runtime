/**
 * What a person is told when the runner does not answer, also when a process keeps the write lock of
 * `runtime.db`, as a runner that hangs in the middle of a write (docs/execution.md, "A runner that
 * takes over"). Reading needs no lock, so the runner can be named.
 */
import { MachineState, type MachineTiming } from "./machine.js";
import { readMachineStatus } from "./machine-status.js";
import { startedAfter } from "./presence.js";
import { isBusy } from "./runtime-tables.js";

/** `runtime.db` stayed locked; nothing was changed. */
export class StoreLockedError extends Error {}

/** What `ask` gives; undefined when another process kept the write lock of `runtime.db` meanwhile. */
export function unlessLocked<T>(ask: () => T): T | undefined {
  try {
    return ask();
  } catch (error) {
    if (isBusy(error)) return undefined;
    throw error;
  }
}

/** What a start says while it waits (`why`, and what is `wanted`), and when it ends (`refusal`). */
interface Unanswered {
  why: string;
  wanted: string;
  refusal: string;
}

/** Of a runner that does not report; `locked` is one more sentence for the refusal. */
export function unanswered(
  { pid, heartbeatAt }: { pid: number; heartbeatAt: number },
  locked = "",
): Unanswered {
  const why = `the runner (pid ${pid}) has not reported since ${new Date(heartbeatAt).toISOString()}, but its process is there`;
  return {
    why,
    wanted: "it to report",
    refusal: `${why} and does not answer. ${locked}Nothing was changed. If it hangs, end that process by hand, then run ofs start`,
  };
}

/** Of a `runtime.db` that nobody else can write to. */
export function lockedStore(
  env: NodeJS.ProcessEnv,
  timing?: MachineTiming,
): Unanswered {
  const runner = readMachineStatus(env, timing).runtimeProcess;
  const there =
    runner !== undefined &&
    (runner.alive ||
      // Another program may have its id by now: nobody is told to end that one.
      (runner.silent && !startedAfter(runner.pid, runner.heartbeatAt)));
  if (there)
    // SQLite does not say who has the lock.
    return unanswered(
      runner,
      "$OFS_HOME/runtime.db is locked, by it or by another ofs process that hangs. ",
    );
  const why =
    "$OFS_HOME/runtime.db is locked by another ofs process, and no runner is there";
  return {
    why,
    wanted: "the lock",
    refusal: `${why}. Nothing was changed. If a process of ofs hangs, end it by hand, then run ofs start`,
  };
}

/** Opens `runtime.db`, which writes when this build has a table the file lacks. */
export function openMachine(
  env: NodeJS.ProcessEnv,
  timing?: MachineTiming,
): MachineState {
  const opened = unlessLocked(() => MachineState.open(env, timing));
  if (opened === undefined)
    throw new StoreLockedError(lockedStore(env, timing).refusal);
  return opened;
}
