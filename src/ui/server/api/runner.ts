/**
 *   GET /api/runner   the runner of this machine: whether one is alive, its process and since
 *                     when, what it was asked to stop by, how many tasks it runs, and whether it
 *                     is the one that serves this control room
 *
 * Read from `runtime.db` opened read-only. It names no folder of this machine.
 */
import { readControlRoomState } from "../../../runtime/control-room-state.js";
import { readMachineStatus } from "../../../runtime/machine.js";
import { readStopAsked } from "../../../runtime/stop-asked.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import type { RunnerResponse } from "./runner-types.js";

/**
 * Whether the runner with this process id is the one that serves this server's process
 * (`ofs start --serve`): what that runner wrote of the control room it supervises names this
 * process, or this process is its child while it writes that. A server somebody started by hand
 * beside a runner is not served by it, whatever that runner serves.
 */
export function servedBy(runnerPid: number, env: NodeJS.ProcessEnv): boolean {
  const room = readControlRoomState(env);
  if (room?.runnerPid !== runnerPid) return false;
  return room.pid === process.pid || process.ppid === runnerPid;
}

function runner(ctx: UiContext): RunnerResponse {
  const { env, now } = ctx.home;
  const { slots, runtimeProcess } = readMachineStatus(env, { now });
  const answer: RunnerResponse = {
    now: ctx.nowIso(),
    alive: runtimeProcess?.alive ?? false,
    running: 0,
    serves: false,
  };
  try {
    answer.limit = ctx.home.config().limits.parallelRuns;
  } catch {
    // A config that is invalid has no limit to say; whether a runner is alive is still true.
  }
  if (runtimeProcess?.alive !== true) return answer;
  const { pid } = runtimeProcess;
  answer.pid = pid;
  answer.startedAt = new Date(runtimeProcess.startedAt).toISOString();
  answer.running = slots.filter((slot) => slot.pid === pid).length;
  answer.serves = servedBy(pid, env);
  const asked = readStopAsked(env);
  if (asked !== undefined) answer.stopping = asked;
  return answer;
}

export const routes: Route[] = [
  { pattern: /^\/api\/runner$/, handle: ({ ctx }) => runner(ctx) },
];
