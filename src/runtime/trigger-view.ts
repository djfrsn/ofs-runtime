/**
 * A factory's poll triggers as a person reads them (`ofs triggers`, the control room's
 * `/api/factory/<id>/triggers`; docs/execution.md, "Poll triggers"): what each one is, its last
 * poll and when it is next due. It reads only: the factory's files offline, as the map reads them
 * (a branch from the commit last fetched, never fetched or copied here), and its state store opened
 * read-only through `ReadHome`. It never runs a poll command, never starts a task and never arms a
 * trigger.
 *
 * "Next due" holds only while an `ofs start` process runs: it is the one that polls. Without one
 * the view says the triggers are not polled and gives no due time.
 */
import { existsSync } from "node:fs";
import type { PollRecord } from "../exec/poll-types.js";
import type { LoadedMarkdownFile } from "../model/types.js";
import type { Store } from "../exec/store.js";
import { validateFactory } from "../load/index.js";
import { dueAfter, type PollTrigger, pollTriggers } from "../load/poll.js";
import {
  componentSourceOptions,
  type RegisteredFactory,
} from "../registry/config.js";
import type { ReadHome } from "./read.js";

/** How many polls the history of one trigger shows when no limit is given. */
const DEFAULT_POLL_LIMIT = 20;

/** One poll trigger: what it is, its last poll, and when it is next due. */
export interface TriggerView {
  automation: string;
  /** The cron of each schedule trigger, as written. */
  schedule: string[];
  /** The command that lists the items. */
  run: string;
  /** The command that claims an item before its task starts; absent: nothing is claimed. */
  claim?: string;
  /** How long a claim stands after it was last made or renewed; set when `claim` is. */
  leaseSeconds?: number;
  maxItems: number;
  timeoutSeconds: number;
  /** The stage its tasks start at; absent: the blueprint's start. */
  stage?: string;
  /** The last poll; absent when it never polled. */
  lastPoll?: PollRecord;
  /** When it is next due, ISO 8601; absent when no runtime process polls. */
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

/** What `ofs triggers` reads: whether triggers are polled, and each factory's. */
export interface TriggersView {
  now: string;
  /** Whether an `ofs start` process is running: only then are triggers polled. */
  polling: boolean;
  factories: FactoryTriggersView[];
}

/** One trigger's recent polls, newest first. */
export interface TriggerPollsView {
  now: string;
  polling: boolean;
  factory: { id: string; name: string };
  trigger: TriggerView;
  polls: PollRecord[];
  /** How many polls the automation has in all. */
  total: number;
}

/** Which factory's trigger, and how many of its polls (default `DEFAULT_POLL_LIMIT`). */
export interface TriggerPollsOptions {
  /** The factory; absent: the one registered factory that has the trigger. */
  only?: RegisteredFactory;
  limit?: number;
}

/** The automation is no poll trigger of the factory. */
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

/** Every automation of the factory as its files have it now, by name; or why they cannot be read. */
async function readAutomations(
  home: ReadHome,
  entry: RegisteredFactory,
): Promise<
  | { automations: Readonly<Record<string, LoadedMarkdownFile>> }
  | { problem: string }
> {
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
      problem: `the factory does not validate (${errors} error${errors === 1 ? "" : "s"}), so ofs start polls none of its triggers; see: ofs validate ${entry.path}`,
    };
  }
  return { automations: effective.loaded.automations };
}

/**
 * When `ofs start` polls the trigger next, as its scheduler decides it: the first time of its
 * schedule after the later of when it was armed and its last poll. A trigger it has not seen yet
 * is armed when it sees it, which is now.
 */
function nextDueOf(
  trigger: PollTrigger,
  store: Store | undefined,
  now: number,
): number | undefined {
  const armed = store?.armedAt(trigger.automation) ?? now;
  const last = store?.lastPollAt(trigger.automation) ?? 0;
  return dueAfter(trigger, Math.max(armed, last));
}

function triggerView(
  trigger: PollTrigger,
  store: Store | undefined,
  polling: boolean,
  now: number,
): TriggerView {
  const view: TriggerView = {
    automation: trigger.automation,
    schedule: [...trigger.schedule],
    run: trigger.run,
    maxItems: trigger.maxItems,
    timeoutSeconds: trigger.timeoutMs / 1000,
    failedInRow: 0,
    failedInRowAtLeast: false,
  };
  if (trigger.stage !== undefined) view.stage = trigger.stage;
  if (trigger.claim !== undefined) view.claim = trigger.claim;
  if (trigger.leaseSeconds !== undefined)
    view.leaseSeconds = trigger.leaseSeconds;
  const last = store?.recentPolls(trigger.automation, 1).polls[0];
  if (last !== undefined) view.lastPoll = last;
  if (last?.result === "failed" && store !== undefined) {
    const failed = store.failedInRow(trigger.automation);
    view.failedInRow = failed.polls;
    view.failedInRowAtLeast = failed.everyKept;
  }
  if (polling) {
    const due = nextDueOf(trigger, store, now);
    if (due !== undefined) view.nextDue = new Date(due).toISOString();
  }
  return view;
}

/** Whether an `ofs start` process is running on this home: the one that polls. */
function isPolling(home: ReadHome): boolean {
  return home.machine().runtimeProcess?.alive === true;
}

/**
 * A factory's automations as its files have them, with the view of each poll trigger among them,
 * when each was first seen by `ofs start`, and the word that tells this runtime's claims from
 * another's (`Store.claimant`). The control room's Automations page reads it; it reads only.
 */
export interface FactoryAutomationsView extends FactoryTriggersView {
  automations: Readonly<Record<string, LoadedMarkdownFile>>;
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
  const read = await readAutomations(home, entry);
  if ("problem" in read) {
    out.problem = read.problem;
    return out;
  }
  out.automations = read.automations;
  const triggers = pollTriggers(read.automations);
  let store: Store | undefined;
  try {
    // A factory never run has no store: its triggers never polled.
    store = triggers.length > 0 ? home.storeOrNone(entry) : undefined;
  } catch (error) {
    out.problem = error instanceof Error ? error.message : String(error);
    return out;
  }
  out.triggers = triggers.map((t) => triggerView(t, store, polling, now));
  for (const { automation } of triggers) {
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

/** The poll triggers of the given factories (every registered one when none is given). */
export async function listTriggers(
  home: ReadHome,
  only?: RegisteredFactory,
): Promise<TriggersView> {
  const polling = isPolling(home);
  const entries = only === undefined ? home.registered() : [only];
  const factories: FactoryTriggersView[] = [];
  for (const entry of entries)
    factories.push(await factoryTriggers(home, entry, polling));
  return { now: new Date(home.now()).toISOString(), polling, factories };
}

/**
 * The last `limit` polls of the automation's trigger, newest first. Without `only`, the automation
 * is looked for in every registered factory and must be in exactly one.
 */
export async function triggerPolls(
  home: ReadHome,
  automation: string,
  options: TriggerPollsOptions = {},
): Promise<TriggerPollsView> {
  const listed = await listTriggers(home, options.only);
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
      `${automation} is a poll trigger of ${found.map((f) => f.factory.name).join(", ")}; choose one with --factory <name>`,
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

/** Why `automation` names no poll trigger, with the automations that have one. */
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
      ? "no automation has a poll trigger"
      : `the automations with a poll trigger: ${names.join(", ")}`;
  return [
    `${automation} is no automation with a poll trigger; ${have}`,
    ...unread.map((u) => `triggers not read in ${u}`),
  ].join("\n");
}
