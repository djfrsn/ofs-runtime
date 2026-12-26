/** How a process becomes the runner of its home, or why it cannot (docs/execution.md, "A runner that takes over"). */
import type { Actor } from "../exec/actor.js";
import type { RunnerBuild } from "./handover.js";
import { lockedStore, unanswered, unlessLocked } from "./locked.js";
import type { HeldRuntime, RuntimeProcessInfo } from "./machine.js";
import type { Runtime } from "./runtime.js";
import { LOCK_WAIT_MS } from "./runtime-tables.js";
import { sleep } from "./sleep.js";
import { LOOK_MS } from "./stop.js";

export class RuntimeBusyError extends Error {
  readonly pid: number;

  constructor(pid: number) {
    super(`another runner (pid ${pid}) is running on this OFS_HOME`);
    this.pid = pid;
  }
}

/** This process cannot be the runner beside one that is there; nothing was changed. */
export class RunnerRefusedError extends Error {}

/** With what a process asks to be the runner; `StartLoopOptions` says what each is. */
interface RunnerAsk {
  takeOver?: { actor: Actor } | undefined;
  build: RunnerBuild;
  signal?: AbortSignal;
}

/** The runner that has the lock, when it is silent; throws when it is a live one. */
function silentHolder(
  holder: RuntimeProcessInfo | undefined,
): RuntimeProcessInfo {
  if (holder?.silent !== true) throw new RuntimeBusyError(holder?.pid ?? 0);
  return holder;
}

/**
 * Becomes the runner of this home, or throws why it cannot. A runner whose process is there and has
 * not reported for a while is given time for its next heartbeat, as after the machine slept: then it
 * is a live one like any other. When none comes, nothing is started: it may still run steps. A
 * `runtime.db` that stays locked is waited for within the same time: no runner can report meanwhile.
 */
export async function becomeRunner(
  { machine, pollMs, env }: Runtime,
  { takeOver, build, signal }: RunnerAsk,
  log: (line: string) => void,
): Promise<HeldRuntime> {
  let forgot = false;
  const ask = () => {
    if (!forgot) machine.forgetReplaced();
    forgot = true;
    return machine.acquireRuntimeLock({ build, takeOver });
  };
  const everyMs = Math.min(pollMs, LOOK_MS);
  // Counted in looks, not in time: the machine may sleep again meanwhile.
  let left = Math.ceil(machine.answerMs / everyMs);
  for (let first = true; ; first = false) {
    const lock = unlessLocked(ask);
    // A look at a locked file took as long as SQLite waits.
    if (lock === undefined) left -= Math.ceil(LOCK_WAIT_MS / everyMs);
    if (lock?.refused !== undefined) throw new RunnerRefusedError(lock.refused);
    if (lock?.held) return lock.held;
    const { why, wanted, refusal } =
      lock === undefined
        ? lockedStore(env, machine)
        : unanswered(silentHolder(lock.holder));
    if (left <= 0 || signal?.aborted === true)
      throw new RunnerRefusedError(refusal);
    if (first)
      log(
        `${why}: waiting up to ${Math.ceil(machine.answerMs / 1000)}s for ${wanted}`,
      );
    left -= 1;
    await sleep(everyMs, signal).done;
  }
}
