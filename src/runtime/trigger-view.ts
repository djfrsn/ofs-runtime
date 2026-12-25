/**
 * What a factory's automations start by themselves, as a person reads them (`ofs triggers`, the
 * control room's `/api/factory/<id>/automations`; docs/execution.md, "Poll triggers" and "Schedules
 * that start a task"): what each one is, the last time it ran and when it is next due. It reads
 * only: the factory's files offline, as the map reads them (a branch from the commit last fetched,
 * never fetched or copied here), and its state store opened read-only through `ReadHome`. It never
 * runs a poll command, never starts a task and never arms a trigger.
 *
 * "Next due" holds only while an `ofs start` process runs: it is the one that fires them. Without
 * one the view says so and gives no due time.
 */
import { existsSync } from "node:fs";
import type { Actor } from "../exec/actor.js";
import { complaintsAsked } from "../exec/complaints.js";
import type { PollRecord } from "../exec/poll-types.js";
import type { Landed, Watch } from "../load/rules/watch.js";
import type { EffectiveFactory, LoadedMarkdownFile } from "../model/types.js";
import type { Store } from "../exec/store.js";
import { factoryPaths } from "../exec/home.js";
import { validateFactory } from "../load/index.js";
import {
  dueAfter,
  firesItself,
  isPoll,
  type PollTrigger,
  readAutomations,
  type TaskAutomation,
} from "../load/poll.js";
import {
  componentSourceOptions,
  type RegisteredFactory,
} from "../registry/config.js";
import { proposesFor } from "./entry-stage.js";
import type { ReadHome } from "./read.js";
import { watchWaits } from "./watch-waits.js";

/** How many polls the history of one trigger shows when no limit is given. */
const DEFAULT_POLL_LIMIT = 20;

/** One automation: what it does, the last time it ran, and when it is next due. */
export interface TriggerView {
  automation: string;
  /** `poll`: it runs a command and starts a task for each new item; `task`: it starts one task. */
  does: "poll" | "task";
  /** `ofs start` fires it by itself: it is on in its file and has a schedule. */
  fires: boolean;
  /** The cron of each schedule trigger, as written. */
  schedule: string[];
  /** The loop its file says it is (`x-ofs.loop`); absent for an automation that is none. */
  loop?: string;
  /** The command that lists the items; a poll's only. */
  run?: string;
  /** In place of `run`: the problem in finished tasks the poll looks for. */
  watch?: Watch;
  /** In place of `run`: which merged changes it has checked. */
  landed?: Landed;
  /** Why the watch counts nothing now, whatever the log holds: its scorer is not validated. */
  waiting?: string;
  /** The command that claims an item before its task starts; absent: nothing is claimed. */
  claim?: string;
  /** How long a claim stands after it was last made or renewed; set when `claim` is. */
  leaseSeconds?: number;
  /** A poll's only. */
  maxItems?: number;
  /** Most of its tasks open at once; absent: no such limit. A poll's only. */
  maxOpen?: number;
  timeoutSeconds?: number;
  /** The stage its tasks start at; absent: the blueprint's start. */
  stage?: string;
  /** Its tasks propose an improvement for what the watch finds, and change nothing. */
  proposes?: true;
  /** The request to run it now that no runner has taken yet (`ofs triggers run`). */
  asked?: { at: string; by?: Actor };
  /** The last poll, or the last start of its task; absent when it never ran. */
  lastPoll?: PollRecord;
  /** When it is next due, ISO 8601; absent when no runner is on, or it does not fire by itself. */
  nextDue?: string;
  /** How many of its newest kept polls failed in a row; 0 when its last poll did not fail. */
  failedInRow: number;
  /** Every kept poll failed, so the run of failures is at least `failedInRow`. */
  failedInRowAtLeast: boolean;
}

interface FactoryTriggersView {
  factory: { id: string; name: string };
  triggers: TriggerView[];
  /** Why the triggers could not be read; `triggers` is empty then. */
  problem?: string;
}

/** What `ofs triggers` reads: whether triggers are fired, and each factory's. */
export interface TriggersView {
  now: string;
  /** Whether an `ofs start` process is running: only then does a trigger fire. */
  polling: boolean;
  factories: FactoryTriggersView[];
}

/** One automation's recent runs (polls, or starts of its task), newest first. */
export interface TriggerPollsView {
  now: string;
  polling: boolean;
  factory: { id: string; name: string };
  trigger: TriggerView;
  polls: PollRecord[];
  /** How many the poll log keeps of it in all. */
  total: number;
}

/** Which factory's trigger, and how many of its polls (default `DEFAULT_POLL_LIMIT`). */
export interface TriggerPollsOptions {
  /** The factory; absent: the one registered factory that has the trigger. */
  only?: RegisteredFactory;
  limit?: number;
}

/** The factory has no such automation, or more than one factory has it. */
export class NoSuchTriggerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoSuchTriggerError";
  }
}

/** The folder the factory's files are read from, offline; or why they cannot be. */
async function sourceRoot(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): Promise<{ root: string } | { problem: string }> {
  if (entry.source === undefined)
    return existsSync(entry.path)
      ? { root: entry.path }
      : { problem: `the factory folder ${entry.path} is gone` };
  const sources = await import("../registry/factory-source.js");
  try {
    const read = await sources.readSource(entry, env, {
      withState: false,
      fetch: false,
      copy: false,
    });
    return { root: read.root };
  } catch (error) {
    if (!(error instanceof sources.FactorySourceError)) throw error;
    return { problem: error.message };
  }
}

/** The factory as its files have it now, its automations among them; or why they cannot be read. */
export async function effectiveFactory(
  home: ReadHome,
  entry: RegisteredFactory,
): Promise<{ effective: EffectiveFactory } | { problem: string }> {
  const source = await sourceRoot(entry, home.env);
  if ("problem" in source) return source;
  const config = home.config();
  const { effective, diagnostics } = await validateFactory(source.root, {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, home.env),
    offline: true,
  });
  if (effective === undefined) {
    const errors = diagnostics.filter((d) => d.severity === "error").length;
    return {
      problem: `the factory does not validate (${errors} error${errors === 1 ? "" : "s"}), so ofs start runs none of its automations; see: ofs validate ${entry.path}`,
    };
  }
  return { effective };
}

/**
 * When `ofs start` runs it next by itself, as its scheduler decides it: the first time of its
 * schedule after the later of when a poll was armed and its last poll, or after the moment the
 * schedule of a task is counted from. One it has not seen yet is counted from when it sees it,
 * which is now.
 */
function nextDueOf(
  trigger: PollTrigger | TaskAutomation,
  store: Store | undefined,
  now: number,
): number | undefined {
  const { automation, schedule } = trigger;
  if (!isPoll(trigger))
    return dueAfter(
      trigger,
      store?.automations.countedFrom(automation, schedule) ?? now,
    );
  const armed = store?.armedAt(automation) ?? now;
  const last = store?.lastPollAt(automation) ?? 0;
  return dueAfter(trigger, Math.max(armed, last));
}

/** What only a poll has: its command or its watch, its claim and its limits. */
function pollFields(trigger: PollTrigger): Partial<TriggerView> {
  const view: Partial<TriggerView> = {
    maxItems: trigger.maxItems,
    timeoutSeconds: trigger.timeoutMs / 1000,
  };
  if (trigger.run !== undefined) view.run = trigger.run;
  if (trigger.watch !== undefined) view.watch = trigger.watch;
  if (trigger.landed !== undefined) view.landed = trigger.landed;
  if (trigger.maxOpen !== undefined) view.maxOpen = trigger.maxOpen;
  if (trigger.claim !== undefined) view.claim = trigger.claim;
  if (trigger.leaseSeconds !== undefined)
    view.leaseSeconds = trigger.leaseSeconds;
  return view;
}

/** What the factory's state holds of the automation: the last time it ran, and who asked for it. */
function stateFields(
  automation: string,
  store: Store,
): Pick<TriggerView, "failedInRow" | "failedInRowAtLeast"> &
  Partial<TriggerView> {
  const last = store.recentPolls(automation, 1).polls[0];
  const failed =
    last?.result === "failed"
      ? store.failedInRow(automation)
      : { polls: 0, everyKept: false };
  const view: ReturnType<typeof stateFields> = {
    failedInRow: failed.polls,
    failedInRowAtLeast: failed.everyKept,
  };
  if (last !== undefined) view.lastPoll = last;
  const ask = store.automations
    .asks()
    .find((one) => one.automation === automation);
  if (ask !== undefined) {
    view.asked = { at: new Date(ask.at).toISOString() };
    if (ask.actor !== undefined) view.asked.by = ask.actor;
  }
  return view;
}

function triggerView(
  trigger: PollTrigger | TaskAutomation,
  store: Store | undefined,
  polling: boolean,
  now: number,
): TriggerView {
  const fires = firesItself(trigger);
  const view: TriggerView = {
    automation: trigger.automation,
    does: isPoll(trigger) ? "poll" : "task",
    fires,
    schedule: [...trigger.schedule],
    ...(isPoll(trigger) ? pollFields(trigger) : undefined),
    failedInRow: 0,
    failedInRowAtLeast: false,
    ...(store === undefined
      ? undefined
      : stateFields(trigger.automation, store)),
  };
  if (trigger.stage !== undefined) view.stage = trigger.stage;
  if (trigger.loop !== undefined) view.loop = trigger.loop;
  if (polling && fires) {
    const due = nextDueOf(trigger, store, now);
    if (due !== undefined) view.nextDue = new Date(due).toISOString();
  }
  return view;
}

/** Whether an `ofs start` process is running on this home: the one that fires them. */
function isPolling(home: ReadHome): boolean {
  return home.machine().runtimeProcess?.alive === true;
}

/**
 * A factory's automations as its files have them, with the view of each (`triggers`: those that
 * nothing fires too), when each poll trigger was first seen by `ofs start`, and the word that tells this runtime's claims from
 * another's (`Store.claimant`). The control room's Automations page reads it; it reads only.
 */
export interface FactoryAutomationsView extends FactoryTriggersView {
  automations: Readonly<Record<string, LoadedMarkdownFile>>;
  /** Whether the agents are asked for complaints (docs/complaints.md); absent with a `problem`. */
  complaints?: boolean;
  /** By automation, ISO 8601: when `ofs start` first saw its poll trigger. */
  armed: Record<string, string>;
  claimantId?: string;
  polling: boolean;
  now: string;
}

export async function factoryAutomations(
  home: ReadHome,
  entry: RegisteredFactory,
  polling = isPolling(home),
): Promise<FactoryAutomationsView> {
  const now = home.now();
  const out: FactoryAutomationsView = {
    factory: { id: entry.id, name: entry.name },
    triggers: [],
    automations: {},
    armed: {},
    polling,
    now: new Date(now).toISOString(),
  };
  const read = await effectiveFactory(home, entry);
  if ("problem" in read) {
    out.problem = read.problem;
    return out;
  }
  const { effective } = read;
  out.automations = effective.loaded.automations;
  out.complaints = complaintsAsked(effective.loaded.factory.data);
  const { polls, tasks } = readAutomations(out.automations);
  const triggers = [...polls, ...tasks].toSorted((a, b) =>
    a.automation.localeCompare(b.automation),
  );
  let store: Store | undefined;
  try {
    // A factory never run has no store: nothing of it ever ran.
    store = triggers.length > 0 ? home.storeOrNone(entry) : undefined;
  } catch (error) {
    out.problem = error instanceof Error ? error.message : String(error);
    return out;
  }
  out.triggers = triggers.map((t) => triggerView(t, store, polling, now));
  const paths = factoryPaths({ name: entry.name, root: entry.path }, home.env);
  for (const view of out.triggers) {
    if (view.watch === undefined) continue;
    if (proposesFor(effective, view)) view.proposes = true;
    const waits = watchWaits({ effective, paths, store }, view.watch);
    if (waits !== undefined) view.waiting = waits;
  }
  for (const { automation } of polls) {
    const at = store?.armedAt(automation);
    if (at !== undefined) out.armed[automation] = new Date(at).toISOString();
  }
  const claimantId = store?.claimant();
  if (claimantId !== undefined) out.claimantId = claimantId;
  return out;
}

async function factoryTriggers(
  home: ReadHome,
  entry: RegisteredFactory,
  polling: boolean,
): Promise<FactoryTriggersView> {
  const { factory, triggers, problem } = await factoryAutomations(
    home,
    entry,
    polling,
  );
  return problem === undefined
    ? { factory, triggers }
    : { factory, triggers, problem };
}

async function everyFactory(
  home: ReadHome,
  only: RegisteredFactory | undefined,
): Promise<TriggersView> {
  const polling = isPolling(home);
  const entries = only === undefined ? home.registered() : [only];
  const factories: FactoryTriggersView[] = [];
  for (const entry of entries)
    factories.push(await factoryTriggers(home, entry, polling));
  return { now: new Date(home.now()).toISOString(), polling, factories };
}

/**
 * What `ofs start` fires by itself in the given factories (every registered one when none is
 * given): the poll triggers, and the schedules that start a task.
 */
export async function listTriggers(
  home: ReadHome,
  only?: RegisteredFactory,
): Promise<TriggersView> {
  const every = await everyFactory(home, only);
  const factories = every.factories.map((f) => ({
    ...f,
    triggers: f.triggers.filter(({ fires }) => fires),
  }));
  return { ...every, factories };
}

/**
 * The last `limit` runs of the automation, newest first, whatever fires it. Without `only`, it is
 * looked for in every registered factory and must be in exactly one.
 */
export async function triggerPolls(
  home: ReadHome,
  automation: string,
  options: TriggerPollsOptions = {},
): Promise<TriggerPollsView> {
  const listed = await everyFactory(home, options.only);
  const found = listed.factories.flatMap((f) =>
    f.triggers
      .filter((t) => t.automation === automation)
      .map((t) => ({ factory: f.factory, trigger: t })),
  );
  const [match] = found;
  if (match === undefined)
    throw new NoSuchTriggerError(noTrigger(automation, listed));
  if (found.length > 1)
    throw new NoSuchTriggerError(
      `${automation} is an automation of ${found.map((f) => f.factory.name).join(", ")}; choose one with --factory <name>`,
    );
  const entry = home.registered().find((e) => e.id === match.factory.id);
  const store = entry === undefined ? undefined : home.storeOrNone(entry);
  const recent = store?.recentPolls(
    automation,
    options.limit ?? DEFAULT_POLL_LIMIT,
  ) ?? { polls: [], total: 0 };
  return {
    now: listed.now,
    polling: listed.polling,
    factory: match.factory,
    trigger: match.trigger,
    polls: recent.polls,
    total: recent.total,
  };
}

/** Why `automation` names no automation, with those there are. */
function noTrigger(automation: string, listed: TriggersView): string {
  const names = listed.factories.flatMap((f) =>
    f.triggers.map((t) =>
      listed.factories.length > 1
        ? `${t.automation} (${f.factory.name})`
        : t.automation,
    ),
  );
  const unread = listed.factories
    .filter((f) => f.problem !== undefined)
    .map((f) => `${f.factory.name}: ${f.problem ?? ""}`);
  const have =
    names.length === 0
      ? "there is none"
      : `the automations: ${names.join(", ")}`;
  return [
    `${automation} is no automation; ${have}`,
    ...unread.map((u) => `automations not read in ${u}`),
  ].join("\n");
}
