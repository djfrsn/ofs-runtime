/**
 * The end of a runner that starts no more steps: it waits for those it has, and while another runner
 * took over from it, it looks whether that one is still there (docs/execution.md, "A runner that
 * takes over").
 */
import { startedAfter } from "./presence.js";
import type { Runtime } from "./runtime.js";
import { sleep } from "./sleep.js";
import type { TakenBack } from "./take-back.js";

/** How long `ofs stop --now` waits for the work it stopped to end, before the process exits anyway. */
const QUIT_GRACE_MS = 5000;

interface LastStepsAsk {
  /** Settles when the work in flight has ended. */
  ended: Promise<unknown>;
  /** Cuts the wait short (`ofs stop --now`). */
  quit: AbortSignal;
  /** Makes this the runner again if it may be (`HeldRuntime.takeBack`). */
  takeBack: (replaced: string | undefined) => TakenBack;
}

type LastSteps =
  | { kind: "ended" | "quit" }
  /** It is the runner again: the one that took over died. */
  | Extract<TakenBack, { kind: "again" }>;

/** Ends the work in flight at once. */
async function cutWork(runtime: Runtime, ended: Promise<unknown>) {
  // The runs give up their leases as their work ends, so the next start need not wait for them.
  const grace = sleep(QUIT_GRACE_MS);
  const agents = runtime.closeAgents().catch(() => undefined);
  await Promise.race([Promise.all([ended, agents]), grace.done]);
  grace.wake();
}

/**
 * Waits until the work in flight has ended, or until this is the runner again. Once its own work
 * has ended it still waits while the process of the other is gone and its heartbeat is not old yet:
 * else nobody would start steps.
 */
export async function lastSteps(
  runtime: Runtime,
  { ended, quit, takeBack }: LastStepsAsk,
): Promise<LastSteps> {
  let done = false;
  let wake: (() => void) | undefined;
  const over = ended.finally(() => {
    done = true;
    wake?.();
  });
  // Thrown below, where it is awaited.
  over.catch(() => undefined);
  let replaced: string | undefined;
  let askedOf: string | undefined;
  for (;;) {
    if (quit.aborted) {
      await cutWork(runtime, ended);
      return { kind: "quit" };
    }
    const at = takeBack(replaced);
    if (at.kind === "again") return at;
    // Kept: another program may get the id before the heartbeat is old, and would pass for the runner.
    if (at.kind === "dying") replaced = at.owner;
    if (at.kind === "silent") {
      // Asked once for each silence: it runs a program.
      const silence = `${at.owner} ${at.heartbeatAt}`;
      if (askedOf !== silence && startedAfter(at.pid, at.heartbeatAt)) {
        askedOf = silence;
        replaced = at.owner;
        continue;
      }
      askedOf = silence;
    }
    if (done && at.kind !== "dying") {
      await over;
      return { kind: "ended" };
    }
    const pause = sleep(runtime.pollMs, quit);
    ({ wake } = pause);
    await pause.done;
  }
}
