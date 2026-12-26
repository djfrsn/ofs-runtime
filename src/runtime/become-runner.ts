/** How a process becomes the runner of its home, or why it cannot (docs/execution.md, "A runner that takes over"). */
import type { Actor } from "../exec/actor.js";
import type { RunnerBuild } from "./handover.js";
import type { HeldRuntime } from "./machine.js";
import type { Runtime } from "./runtime.js";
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

/**
 * Becomes the runner of this home, or throws why it cannot. A runner whose process is there and has
 * not reported for a while is given time for its next heartbeat, as after the machine slept: then it
 * is a live one like any other. When none comes, nothing is started: it may still run steps.
 */
export async function becomeRunner(
  { machine, pollMs }: Runtime,
  { takeOver, build, signal }: RunnerAsk,
  log: (line: string) => void,
): Promise<HeldRuntime> {
  machine.forgetReplaced();
  const everyMs = Math.min(pollMs, LOOK_MS);
  // Counted in looks, not in time: the machine may sleep again meanwhile.
  const looks = Math.ceil(machine.answerMs / everyMs);
  for (let left = looks; ; left -= 1) {
    const lock = machine.acquireRuntimeLock({ build, takeOver });
    if (lock.refused !== undefined) throw new RunnerRefusedError(lock.refused);
    if (lock.held) return lock.held;
    const { pid = 0, silent = false, heartbeatAt = 0 } = lock.holder ?? {};
    if (!silent) throw new RuntimeBusyError(pid);
    const since = `the runner (pid ${pid}) has not reported since ${new Date(heartbeatAt).toISOString()}, but its process is there`;
    if (left <= 0 || signal?.aborted === true)
      throw new RunnerRefusedError(
        `${since} and does not answer. Nothing was changed. If it hangs, end that process by hand, then run ofs start`,
      );
    if (left === looks)
      log(
        `${since}: waiting up to ${Math.ceil(machine.answerMs / 1000)}s for it to report`,
      );
    await sleep(everyMs, signal).done;
  }
}
