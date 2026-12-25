/**
 * The automations of a factory, for the Automations page of the new control room:
 *
 *   GET /api/factory/<id>/automations          every automation of its files: what fires it,
 *                                              whether `ofs start` fires it, its last run and
 *                                              when it is next due
 *   GET /api/factory/<id>/automations/<name>   one of them and its last runs, newest first
 *                                              (`?limit=`, default 20, at most 200)
 *
 * It reads what `ofs triggers` reads (`runtime/trigger-view.ts`) and, besides, the automations
 * that nothing fires. It runs no command and arms nothing. What comes from
 * outside (a poll's reason, the end of its command's output) is cut and names no folder of this
 * machine; why a factory's files could not be read is said without the folder.
 */
import { scrubPaths } from "../../../model/commands.js";
import { homedir } from "node:os";
import { z } from "zod";
import type { PollRecord } from "../../../exec/poll-types.js";
import type { Store } from "../../../exec/store.js";
import { isEnabled } from "../../../load/poll.js";
import type { LoadedMarkdownFile } from "../../../model/types.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { readerName } from "../../../runtime/actor.js";
import {
  type FactoryAutomationsView,
  factoryAutomations,
  type TriggerView,
} from "../../../runtime/trigger-view.js";
import { storedLabels } from "../../../runtime/records.js";
import { titleOf, type UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type {
  AutomationKind,
  AutomationPollsResponse,
  AutomationPollView,
  AutomationsResponse,
  AutomationView,
} from "./automations-types.js";

const DEFAULT_LIMIT = 20;
const MOST_POLLS = 200;
/** The most of a text from outside that is sent: a reason, a command, the end of an output. */
const MOST_REASON = 1000;
const MOST_OUTPUT = 4000;
const MOST_ABOUT = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

function entryOf(ctx: UiContext, id: string): RegisteredFactory {
  const found = ctx.home.registered().find((e) => e.id === id);
  if (!found) throw new HttpError(404, "no such factory");
  return found;
}

/** What this route reads of a trigger of an automation's file; anything else of it is left. */
const TRIGGER = z.looseObject({
  provider: z.string().optional().catch(undefined),
  event: z.string().optional().catch(undefined),
  schedule: z.looseObject({ cron: z.string() }).optional().catch(undefined),
});

/** What this route reads of an automation's file. The runtime's own loader says whether it is valid. */
const FILE = z.looseObject({
  displayName: z.string().optional().catch(undefined),
  triggers: z.array(TRIGGER.optional().catch(undefined)).catch([]),
  "x-ofs": z
    .looseObject({ poll: z.looseObject({}) })
    .optional()
    .catch(undefined),
});

type AutomationFile = z.infer<typeof FILE>;

/** The triggers of the file that are read as one. */
const triggersOf = (file: AutomationFile) =>
  file.triggers.filter((trigger) => trigger !== undefined);

/**
 * A text from outside (why a poll failed, what its command printed, why an item was refused)
 * without any folder of this machine: the factory's folder and the home are named as what they
 * are, and every other path from a root is `<path>`, by the function that scrubs the texts of the
 * improvement report and the numbers (`scrubPaths`).
 */
function scrubber(ctx: UiContext, entry: RegisteredFactory) {
  const home = ctx.home.env["HOME"] ?? homedir();
  const folders: Array<[string, string]> = [
    [entry.path, "<factory>"],
    [home, "<home>"],
  ];
  return (text: string): string =>
    scrubPaths(
      folders.reduce(
        (out, [folder, word]) =>
          folder.length > 1 ? out.replaceAll(folder, word) : out,
        text,
      ),
    );
}

const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text;

/** The end of a text: where a command says what went wrong. */
const tail = (text: string, most: number) =>
  text.length > most ? `…${text.slice(text.length - most + 1)}` : text;

/** Why the files could not be read, without the folder the runtime's own words name. */
function problemOf(problem: string): string {
  const errors = /does not validate \((\d+ errors?)\)/.exec(problem)?.[1];
  return errors === undefined
    ? "the factory's files cannot be read, so its automations are not known here"
    : `the factory does not validate (${errors}), so ofs start runs none of its automations`;
}

function pollView(
  poll: PollRecord,
  store: Store | undefined,
  scrub: (text: string) => string,
): AutomationPollView {
  const view: AutomationPollView = {
    at: poll.at,
    result: poll.result,
    exitCode: poll.exitCode,
    items: poll.items,
    new: poll.new,
    started: poll.started.map(({ key, taskId }) => {
      const task = store?.getTask(taskId);
      return store === undefined || task === undefined
        ? { key, taskId }
        : {
            key,
            taskId,
            title: titleOf(task.request),
            ...storedLabels(store, taskId),
            status: task.status,
          };
    }),
    held: poll.held,
    refused: poll.refused.map(({ key, reason }) => ({
      key,
      reason: cut(scrub(reason), MOST_REASON),
    })),
    skipped: poll.skipped ?? [],
  };
  if (poll.ran !== undefined) view.ran = poll.ran;
  if (poll.asked !== undefined) view.asked = poll.asked;
  if (poll.reason !== undefined)
    view.reason = cut(scrub(poll.reason), MOST_REASON);
  if (poll.output !== undefined)
    view.output = tail(scrub(poll.output), MOST_OUTPUT);
  if (poll.claims !== undefined)
    view.claims = {
      renewed: poll.claims.renewed.length,
      ended: poll.claims.ended.length,
      lost: poll.claims.lost.length,
      problems: poll.claims.problems.map(({ key, reason }) => ({
        key,
        reason: cut(scrub(reason), MOST_REASON),
      })),
    };
  return view;
}

/** The triggers of the file that are no schedule, as `provider event`. */
const hooksOf = (file: AutomationFile): string[] =>
  triggersOf(file)
    .filter(({ provider }) => provider !== "schedule")
    .map(({ provider, event }) =>
      cut(
        [provider, event].filter((word) => word !== undefined).join(" "),
        MOST_ABOUT,
      ),
    );

const schedulesOf = (file: AutomationFile): string[] =>
  triggersOf(file).flatMap(({ provider, schedule }) =>
    provider === "schedule" && schedule !== undefined
      ? [cut(schedule.cron, MOST_ABOUT)]
      : [],
  );

function kindOf(
  file: AutomationFile,
  schedule: readonly string[],
  hooks: readonly string[],
): AutomationKind {
  if (file["x-ofs"] !== undefined) return "poll";
  if (schedule.length > 0) return "schedule";
  return hooks.length > 0 ? "hook" : "none";
}

/** Which loop it is, what it watches and why that starts nothing now. */
function loopView({
  loop,
  watch,
  waiting,
  maxOpen,
}: TriggerView): Partial<AutomationView> {
  const view: Partial<AutomationView> = {};
  if (loop !== undefined) view.loop = loop;
  if (watch !== undefined) view.watch = watch;
  if (waiting !== undefined) view.waiting = waiting;
  if (maxOpen !== undefined) view.maxOpen = maxOpen;
  return view;
}

/** What the runtime reads of it: a poll's command and limits, its last run and when it is next. */
function firedView(
  trigger: TriggerView,
  store: Store | undefined,
  scrub: (text: string) => string,
): Partial<AutomationView> {
  const view: Partial<AutomationView> = {
    ...loopView(trigger),
    fires: trigger.fires,
  };
  if (trigger.run !== undefined) view.run = cut(trigger.run, MOST_REASON);
  if (trigger.maxItems !== undefined) view.maxItems = trigger.maxItems;
  if (trigger.timeoutSeconds !== undefined)
    view.timeoutSeconds = trigger.timeoutSeconds;
  if (trigger.asked !== undefined) view.asked = trigger.asked;
  if (trigger.claim !== undefined) view.claim = cut(trigger.claim, MOST_REASON);
  if (trigger.leaseSeconds !== undefined)
    view.leaseSeconds = trigger.leaseSeconds;
  if (trigger.stage !== undefined) view.stage = trigger.stage;
  if (trigger.proposes) view.proposes = true;
  if (trigger.nextDue !== undefined) view.nextDue = trigger.nextDue;
  if (trigger.lastPoll !== undefined)
    view.lastPoll = pollView(trigger.lastPoll, store, scrub);
  const starting = store?.lastStartingPoll(trigger.automation);
  if (starting !== undefined) view.lastTask = pollView(starting, store, scrub);
  return view;
}

function automationView(
  name: string,
  doc: LoadedMarkdownFile,
  read: FactoryAutomationsView,
  store: Store | undefined,
  scrub: (text: string) => string,
): AutomationView {
  const trigger = read.triggers.find((t) => t.automation === name);
  const file = FILE.parse(doc.data);
  const hooks = hooksOf(file);
  const schedule = trigger?.schedule ?? schedulesOf(file);
  const view: AutomationView = {
    name,
    about: cut(doc.body.trim().split("\n")[0] ?? "", MOST_ABOUT),
    file: `automations/${name}/automation.md`,
    kind: kindOf(file, schedule, hooks),
    enabled: isEnabled(doc.data),
    fires: false,
    schedule,
    hooks,
    failedInRow: trigger?.failedInRow ?? 0,
    failedInRowAtLeast: trigger?.failedInRowAtLeast ?? false,
  };
  const title = file.displayName?.trim() ?? "";
  if (title !== "") view.title = cut(title, MOST_ABOUT);
  const armedAt = read.armed[name];
  if (armedAt !== undefined) view.armedAt = armedAt;
  return trigger === undefined
    ? view
    : { ...view, ...firedView(trigger, store, scrub) };
}

/** The store of a factory that has one; a factory never run has none, and nothing ran. */
function storeOf(ctx: UiContext, entry: RegisteredFactory): Store | undefined {
  try {
    return ctx.home.storeOrNone(entry);
  } catch {
    return undefined;
  }
}

async function readAll(ctx: UiContext, id: string) {
  const entry = entryOf(ctx, id);
  const read = await factoryAutomations(ctx.home, entry);
  const store = read.triggers.length > 0 ? storeOf(ctx, entry) : undefined;
  const scrub = scrubber(ctx, entry);
  const response: AutomationsResponse = {
    now: read.now,
    polling: read.polling,
    factory: read.factory,
    automations: Object.entries(read.automations)
      .map(([name, doc]) => automationView(name, doc, read, store, scrub))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  };
  if (read.complaints !== undefined) response.complaints = read.complaints;
  if (read.problem !== undefined) response.problem = problemOf(read.problem);
  if (read.claimantId !== undefined)
    response.claimant = `${readerName(ctx.home)}/${read.claimantId}`;
  return { response, store, scrub };
}

function limitOf(text: string | null): number {
  if (text === null) return DEFAULT_LIMIT;
  const limit = Number(text);
  if (!/^\d+$/.test(text) || limit < 1 || limit > MOST_POLLS)
    throw new HttpError(400, `limit is a whole number from 1 to ${MOST_POLLS}`);
  return limit;
}

async function one(
  ctx: UiContext,
  id: string,
  name: string,
  limitText: string | null,
): Promise<AutomationPollsResponse> {
  const limit = limitOf(limitText);
  const { response, store, scrub } = await readAll(ctx, id);
  const automation = response.automations.find((a) => a.name === name);
  if (automation === undefined) throw new HttpError(404, "no such automation");
  const recent = store?.recentPolls(name, limit) ?? { polls: [], total: 0 };
  const { now, polling, factory, claimant } = response;
  const answer: AutomationPollsResponse = {
    now,
    polling,
    factory,
    automation,
    polls: recent.polls.map((poll) => pollView(poll, store, scrub)),
    total: recent.total,
    limit,
    day: store?.pollCounts(name, ctx.now() - DAY_MS) ?? { polls: 0, failed: 0 },
  };
  if (claimant !== undefined) answer.claimant = claimant;
  return answer;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/automations$/,
    handle: async ({ ctx, params }) =>
      (await readAll(ctx, params["id"] ?? "")).response,
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/automations\/(?<name>[^/]+)$/,
    handle: ({ ctx, params, url }) =>
      one(
        ctx,
        params["id"] ?? "",
        decodeURIComponent(params["name"] ?? ""),
        url.searchParams.get("limit"),
      ),
  },
];
