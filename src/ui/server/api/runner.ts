/**
 *   GET /api/runner   the runner of this machine: whether one is alive, its process and since
 *                     when, what it was asked to stop by, how many tasks it runs and when one of
 *                     them last did something, whether it is the one that serves this control
 *                     room, and the name of the home's folder
 *
 * Read from `runtime.db` and the stores of the tasks it runs, opened read-only. Of the home it gives
 * the folder's own name alone, and no path of this machine.
 */
import { basename } from "node:path";
import type { RegisteredFactory } from "../../../registry/config.js";
import { readControlRoomState } from "../../../runtime/control-room-state.js";
import { slotLimit } from "../../../runtime/factory-slots.js";
import type { SlotHolder } from "../../../runtime/machine.js";
import { readMachineStatus } from "../../../runtime/machine-status.js";
import { readStopAsked } from "../../../runtime/stop-asked.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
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

/**
 * When the newest event of the tasks in `slots` was written. A store that cannot be read has none,
 * and neither has a benchmark's trial, whose events are in the factory's benchmark store.
 */
function lastActivityOf(
  { home }: UiContext,
  slots: readonly SlotHolder[],
  factories: readonly RegisteredFactory[],
): string | undefined {
  const times = slots.flatMap(({ factoryId, taskId }) => {
    const entry = factories.find(({ id }) => id === factoryId);
    const store = entry && home.tryStore(entry);
    const row = store?.lastRawTaskEvent(taskId);
    return (row && readEventBody(row.body)?.time) ?? [];
  });
  return times.toSorted().at(-1);
}

function runner(ctx: UiContext): RunnerResponse {
  const { env, now } = ctx.home;
  const { slots, runtimeProcess, handingOver } = readMachineStatus(env, {
    now,
  });
  const answer: RunnerResponse = {
    now: ctx.nowIso(),
    home: basename(ctx.home.home),
    alive: runtimeProcess?.alive ?? false,
    running: 0,
    serves: false,
  };
  let factories: readonly RegisteredFactory[] = [];
  try {
    const config = ctx.home.config();
    answer.limit = slotLimit(config, (entry) => ctx.home.storeOrNone(entry));
    factories = config.factories;
  } catch {
    // A config that is invalid has no limit to say, and no factory whose log could be read; whether
    // a runner is alive is still true.
  }
  if (runtimeProcess?.alive !== true) return answer;
  const { pid } = runtimeProcess;
  answer.pid = pid;
  answer.startedAt = new Date(runtimeProcess.startedAt).toISOString();
  // A runner that hands over is stopped with this one, and its steps are cut or waited for alike.
  const pids = new Set([pid, ...handingOver.map((old) => old.pid)]);
  const held = slots.filter((slot) => pids.has(slot.pid));
  answer.running = held.length;
  const lastActivity = lastActivityOf(ctx, held, factories);
  if (lastActivity !== undefined) answer.lastActivity = lastActivity;
  answer.serves = servedBy(pid, env);
  const asked = readStopAsked(env);
  if (asked !== undefined) answer.stopping = asked;
  return answer;
}

export const routes: Route[] = [
  { pattern: /^\/api\/runner$/, handle: ({ ctx }) => runner(ctx) },
];
