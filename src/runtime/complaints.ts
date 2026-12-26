/**
 * What a person decides about a group of complaints (docs/complaints.md): put it away, take one
 * complaint out of it, or start the one task that fixes it. Not guarded here: `human.ts` wraps them with the human-only guard, and
 * only the CLI imports that module.
 */
import {
  COMPLAINT_EVENTS,
  groupComplaints,
  groupIdOf,
} from "../complaints/groups.js";
import {
  groupNamed,
  type FixView,
  type GroupView,
} from "../complaints/read.js";
import { FIX_CRITERION, fixRequest } from "../complaints/request.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import type { Who } from "../exec/interventions.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { runtimeProcessAlive, startTask } from "./api.js";
import { chooseFactory } from "./choose-factory.js";
import { factoryRef, LookupError, type FactoryRef } from "./records.js";
import type { Runtime } from "./runtime.js";

/** Who decided, as the events carry it. */
const decidedBy = ({ by, channel, interactive, actor }: Who) => {
  const out: Omit<PayloadMap["complaint.fix_started"], "group"> = {
    by,
    channel: channel ?? "api",
  };
  if (interactive !== undefined) out.interactive = interactive;
  if (actor !== undefined) out.actor = actor;
  return out;
};

export interface DismissedGroup {
  factory: FactoryRef;
  group: GroupView;
  /** False when it was away already: nothing was written. */
  changed: boolean;
}

/** Puts a group away until a new complaint of it comes in. */
export async function dismissGroup(
  runtime: Runtime,
  id: string,
  options: { factory?: string; reason?: string; who: Who },
): Promise<DismissedGroup> {
  const entry = await chooseFactory(runtime, options.factory);
  const store = runtime.store(entry);
  return store.transaction(() => {
    const group = groupNamed(store, id, entry.name);
    const factory = factoryRef(entry);
    if (group.away) return { factory, group, changed: false };
    const payload: PayloadMap["complaint.dismissed"] = {
      group: id,
      ...decidedBy(options.who),
    };
    const reason = options.reason?.trim();
    if (reason !== undefined && reason !== "") payload.reason = reason;
    // An event belongs to a task: this one to the task that reported the group last.
    const taskId = group.complaints.at(-1)?.task.id ?? "";
    store.append(taskId, [newEvent("complaint.dismissed", payload)], {
      runId: rootRunId(taskId),
    });
    return {
      factory,
      group: groupNamed(store, id, entry.name),
      changed: true,
    };
  });
}

export interface TakenOut {
  factory: FactoryRef;
  complaint: string;
  /** The group it was in. */
  from: string;
  /** The group it is in now. */
  group: string;
  /** False when it was alone in its group already: nothing was written. */
  changed: boolean;
}

/** Takes one complaint out of its group, into one of its own, where no later sorting moves it. */
export async function takeOut(
  runtime: Runtime,
  complaint: string,
  options: { factory?: string; who: Who },
): Promise<TakenOut> {
  const entry = await chooseFactory(runtime, options.factory);
  const store = runtime.store(entry);
  return store.transaction(() => {
    const found = groupComplaints(store.factoryEventsOf(COMPLAINT_EVENTS)).find(
      ({ reports }) => reports.some(({ id }) => id === complaint),
    );
    const report = found?.reports.find(({ id }) => id === complaint);
    if (found === undefined || report === undefined)
      throw new LookupError(
        `no complaint ${complaint} in ${entry.name} (ofs complaints <group> shows the id of each)`,
      );
    const from = found.id;
    const factory = factoryRef(entry);
    if (found.reports.length === 1)
      return { factory, complaint, from, group: from, changed: false };
    const group = groupIdOf(`taken ${complaint} ${from}`);
    const payload = { complaint, from, group, ...decidedBy(options.who) };
    store.append(report.taskId, [newEvent("complaint.taken_out", payload)], {
      runId: rootRunId(report.taskId),
    });
    return { factory, complaint, from, group, changed: true };
  });
}

export interface GroupFix {
  factory: FactoryRef;
  group: string;
  fix: FixView;
  /** False when a fix was running already: no second task was started. */
  started: boolean;
  /** Whether a runner is on to take the task; without one it waits. */
  runnerAlive: boolean;
}

/** A fix of the group was started by another process after this one had looked. */
class FixRunningError extends Error {}

/** The fix of the group while its task has not ended. */
function runningFix(
  store: Store,
  id: string,
  entry: RegisteredFactory,
): FixView | undefined {
  const { fix } = groupNamed(store, id, entry.name);
  return fix?.state === "running" ? fix : undefined;
}

/**
 * Starts the one task that fixes a group, queued as `ofs run --detach` queues one. The link to the
 * group is written in the transaction that creates the task, where it is asked once more whether a
 * fix is running: a command that is stopped has done both or neither, and of two only one starts it.
 */
export async function startFix(
  runtime: Runtime,
  id: string,
  options: { factory?: string; who: Who },
): Promise<GroupFix> {
  const entry = await chooseFactory(runtime, options.factory);
  const store = runtime.store(entry);
  const group = groupNamed(store, id, entry.name);
  const answer = (started: boolean): GroupFix => {
    const { fix } = groupNamed(store, id, entry.name);
    if (fix === undefined) throw new Error(`the fix of ${id} is not recorded`);
    return {
      factory: factoryRef(entry),
      group: id,
      fix,
      started,
      runnerAlive: runtimeProcessAlive(runtime),
    };
  };
  if (runningFix(store, id, entry) !== undefined) return answer(false);
  const { who } = options;
  const start: Parameters<typeof startTask>[1] = {
    request: fixRequest(group),
    criteria: [FIX_CRITERION],
    detach: true,
    factory: entry.id,
    onCreated: (taskId) => {
      if (runningFix(store, id, entry) !== undefined)
        throw new FixRunningError();
      const payload = { group: id, ...decidedBy(who) };
      store.append(taskId, [newEvent("complaint.fix_started", payload)], {
        runId: rootRunId(taskId),
      });
    },
  };
  if (who.actor !== undefined) start.actor = who.actor;
  try {
    await startTask(runtime, start);
  } catch (error) {
    if (error instanceof FixRunningError) return answer(false);
    throw error;
  }
  return answer(true);
}
