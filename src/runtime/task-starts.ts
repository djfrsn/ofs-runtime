/**
 * Starting the task of an automation that has no poll (docs/execution.md, "Schedules that start a
 * task"): one task with the automation's text as its request and its `stage` as the entry stage,
 * queued as `ofs run --detach` queues it, when a time of its schedule has come or when somebody
 * asked for it. What the automation's file says is read again at that moment, so one that was
 * switched off meanwhile starts nothing.
 *
 * The time, or the request, is taken in the transaction that creates the task and writes the
 * record in the poll log. So a runner that dies has either done all of it or none, and of two
 * runners one finds it taken. A start that is refused is recorded with its reason, and the time or
 * the request is used up: nothing is tried again before the next one.
 */
import { actorText, type Actor, RUNTIME_ACTOR } from "../exec/actor.js";
import type { AutomationAsk } from "../exec/automation-state.js";
import type { PollKeep, PollRecord } from "../exec/poll-types.js";
import type { Store } from "../exec/store.js";
import {
  dueAfter,
  firesItself,
  readAutomations,
  type TaskAutomation,
} from "../load/poll.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import { startTask, type StartOptions } from "./api.js";
import type { Runtime } from "./runtime.js";

/** Why an automation runs: a time of its schedule that came, counted from `from`, or a request. */
export type Reason =
  | { due: number; from: number }
  /** `poll`: the automation is a poll trigger, whose request is refused before it polls. */
  | { ask: AutomationAsk; poll?: true };

/** Where an automation is run: the factory and its store, open for writing. */
export interface At {
  runtime: Runtime;
  entry: RegisteredFactory;
  store: Store;
}

/** Another runner took the time or the request first. */
class TakenError extends Error {}

/** The poll log's lifetimes, as the machine config sets them. */
export function keepOf(runtime: Runtime): PollKeep {
  const { keepDays, keepPolls } = runtime.config().triggers;
  return { days: keepDays, polls: keepPolls };
}

/**
 * Why the automation is not run for whoever asked, or undefined when it is: one that its file
 * switches off runs for a person alone.
 */
export function askRefusal(
  {
    automation,
    enabled,
    loop,
  }: Pick<TaskAutomation, "automation" | "enabled" | "loop">,
  actor: Actor | undefined,
): string | undefined {
  if (enabled || actor?.kind === "person") return undefined;
  const why =
    loop === undefined
      ? "enabled: false"
      : "a loop is on only with enabled: true";
  return `${automation} is switched off in its file (${why}), and only a person runs such an automation`;
}

/**
 * The time of the schedule that has come, or undefined. A schedule no runner has seen as it is
 * written now is counted from now, so nothing of the past is due. Of the times missed while no
 * runner ran the first is due, once: taking it counts on from the moment it is taken.
 */
export function dueTime(
  { store }: Pick<At, "store">,
  automation: TaskAutomation,
  now: number,
): Reason | undefined {
  if (!firesItself(automation)) return undefined;
  const { automation: name, schedule } = automation;
  const from = store.automations.countedFrom(name, schedule);
  if (from === undefined) {
    store.automations.countFrom(name, schedule, now);
    return undefined;
  }
  const due = dueAfter(automation, from);
  return due === undefined || due > now ? undefined : { due, from };
}

/** Takes what the automation runs for; to be called in the transaction that writes what came of it. */
function take({ store }: At, name: string, why: Reason, now: number): void {
  const taken =
    "ask" in why
      ? store.automations.takeAsk(why.ask)
      : store.automations.takeDue(name, why.from, now);
  if (!taken) throw new TakenError();
}

/** The record of a run that has started nothing yet. */
function newRecord(name: string, why: Reason, now: number): PollRecord {
  const record: PollRecord = {
    automation: name,
    at: new Date(now).toISOString(),
    result: "ok",
    exitCode: null,
    items: 0,
    new: 0,
    started: [],
    held: [],
    refused: [],
  };
  if (!("poll" in why)) record.ran = "task";
  if ("ask" in why && why.ask.actor !== undefined) record.asked = why.ask.actor;
  return record;
}

/** `schedule web/nightly, due 2026-03-04T03:00:00.000Z`, or who asked for it. */
function which({ entry }: At, name: string, why: Reason): string {
  if (!("ask" in why))
    return `schedule ${entry.name}/${name}, due ${new Date(why.due).toISOString()}`;
  const { actor } = why.ask;
  return `automation ${entry.name}/${name}, asked for${actor === undefined ? "" : ` by ${actorText(actor)}`}`;
}

/** Records that nothing was started, and why; returns the line that says so. */
export function refuseRun(
  at: At,
  name: string,
  why: Reason,
  reason: string,
): string | undefined {
  const now = at.store.now();
  const record = newRecord(name, why, now);
  record.result = "failed";
  record.reason = reason;
  try {
    at.store.transaction(() => {
      take(at, name, why, now);
      at.store.recordPoll(record, { keep: keepOf(at.runtime) });
    });
  } catch (error) {
    if (error instanceof TakenError) return undefined;
    throw error;
  }
  return `${which(at, name, why)}: nothing started: ${reason}`;
}

/** The automation as the factory's files have it at this moment, and the commit they were read at. */
async function readNow({ runtime, entry }: At, name: string) {
  const use = await runtime.use(entry);
  try {
    const { tasks } = readAutomations(use.build.effective.loaded.automations);
    const { source, commit } = use.source;
    const read: BranchCommit | undefined =
      source === "branch" && commit !== undefined ? { commit } : undefined;
    return {
      automation: tasks.find(({ automation }) => automation === name),
      commit: read,
    };
  } finally {
    await use.done();
  }
}

/** What its task is started with. */
function startOf(
  at: At,
  automation: TaskAutomation,
  why: Reason,
  commit: BranchCommit | undefined,
): StartOptions {
  const asked = "ask" in why;
  const start: StartOptions = {
    request: automation.text,
    detach: true,
    // Created on the commit the automation was just read at.
    chosen: { entry: at.entry, at: commit },
    trigger: {
      automation: automation.automation,
      key: new Date(asked ? why.ask.at : why.due).toISOString(),
      by: asked ? "asked" : "schedule",
    },
    actor: (asked ? why.ask.actor : undefined) ?? RUNTIME_ACTOR,
  };
  if (automation.stage !== undefined) start.entryStage = automation.stage;
  if (automation.loop !== undefined && start.trigger !== undefined)
    start.trigger.loop = automation.loop;
  return start;
}

/**
 * Runs the automation for `why`, and returns the line that says what came of it; undefined when
 * there is nothing to say: another runner took it, or the time came for one that is off now.
 * Throws when the factory's files cannot be read: nothing is taken then.
 */
export async function startAutomation(
  at: At,
  name: string,
  why: Reason,
): Promise<string | undefined> {
  const { runtime, store } = at;
  const { automation, commit } = await readNow(at, name);
  if (!("ask" in why) && (automation === undefined || !firesItself(automation)))
    return undefined;
  if (automation === undefined)
    return refuseRun(
      at,
      name,
      why,
      "the factory's files have no such automation",
    );
  const refusal =
    "ask" in why ? askRefusal(automation, why.ask.actor) : undefined;
  if (refusal !== undefined) return refuseRun(at, name, why, refusal);
  if (automation.text === "") return refuseRun(at, name, why, NO_REQUEST);
  const now = store.now();
  const record = newRecord(name, why, now);
  const start = startOf(at, automation, why, commit);
  start.onCreated = (taskId) => {
    take(at, name, why, now);
    record.started = [{ key: start.trigger?.key ?? "", taskId }];
    store.recordPoll(record, { keep: keepOf(runtime) });
  };
  try {
    const { task } = await startTask(runtime, start);
    return `${which(at, name, why)}: started ${task.id}`;
  } catch (error) {
    if (error instanceof TakenError) return undefined;
    const reason = error instanceof Error ? error.message : String(error);
    return refuseRun(at, name, why, reason);
  }
}

/** Why an automation without a text starts nothing. */
export const NO_REQUEST =
  "its file has no text under the frontmatter, so its task would have no request";
