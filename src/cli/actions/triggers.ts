/**
 * The work of `ofs triggers`, and not of `ofs triggers run` (`trigger-run.ts`);
 * `src/cli/commands/start.ts` declares both. It opens
 * `$OFS_HOME` read-only (`ReadHome`): it never runs a poll, starts no task and writes no store.
 */
import { actorText } from "../../exec/actor.js";
import type { PollRecord } from "../../exec/poll-types.js";
import { ANY_PROBLEM } from "../../load/rules/watch.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { selectFactory } from "../../registry/registry.js";
import {
  openReadHome,
  type ReadHome,
  type ReadHomeOptions,
} from "../../runtime/read.js";
import {
  listTriggers,
  NoSuchTriggerError,
  triggerPolls,
  type TriggerPollsOptions,
  type TriggerPollsView,
  type TriggersView,
  type TriggerView,
} from "../../runtime/trigger-view.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { json } from "../shared.js";
import { claimsText, skippedText } from "../../runtime/work-source.js";
import { cutToWidth } from "../text-width.js";

export interface TriggersFlags {
  factory?: string;
  limit?: string;
  failed?: boolean;
  json?: boolean;
}

const NOT_POLLED =
  "no ofs start process is running: no trigger fires (start one with: ofs start)";

const NONE_FAILED = "no trigger's last run failed";

/** What came of a run: a poll's counts, as `ofs start` names them, or that the one task started. */
function counts(poll: PollRecord): string {
  if (poll.ran === "task")
    return poll.started.length > 0 ? "task started" : "nothing started";
  // Only a trigger with a claim skips: the line of every other trigger reads as it did.
  const skipped =
    poll.skipped === undefined ? "" : `, ${poll.skipped.length} skipped`;
  return `${poll.items} item${poll.items === 1 ? "" : "s"}, ${poll.new} new, ${poll.started.length} started, ${poll.held.length} held, ${poll.refused.length} refused${skipped}`;
}

/** Who asked for the run, for one that no schedule fired. */
const askedText = ({ asked }: PollRecord): string =>
  asked === undefined ? "" : `, asked for by ${actorText(asked)}`;

/** A run on one line: its time, its result, its counts and who asked for it. */
function pollSummary(poll: PollRecord): string {
  const result =
    poll.result === "failed" ? `failed: ${poll.reason ?? ""}` : "ok";
  return `${poll.at}  ${result}; ${counts(poll)}${askedText(poll)}`;
}

/** What the poll started, held and refused, a line each, indented. */
function pollItems(poll: PollRecord, indent: string): string[] {
  const out: string[] = [];
  if (poll.ran === "task")
    for (const { taskId } of poll.started)
      out.push(`${indent}started ${taskId}`);
  else if (poll.started.length > 0)
    out.push(
      `${indent}started ${poll.started.map((s) => `${s.taskId} (${s.key})`).join(", ")}`,
    );
  if (poll.held.length > 0) out.push(`${indent}held ${poll.held.join(", ")}`);
  for (const r of poll.refused)
    out.push(`${indent}refused ${r.key}: ${r.reason}`);
  for (const s of poll.skipped ?? [])
    out.push(`${indent}skipped ${skippedText(s)}`);
  for (const line of claimsText(poll.claims)) out.push(`${indent}${line}`);
  return out;
}

function dueLine(trigger: TriggerView, polling: boolean, now: string): string {
  if (!trigger.fires)
    return "next due: never by itself; run it now with: ofs triggers run";
  if (!polling) return `next due: ${notNow(trigger)}`;
  if (trigger.nextDue === undefined)
    return "next due: never (no time of its schedule comes)";
  return `next due: ${trigger.nextDue}${trigger.nextDue <= now ? " (due now)" : ""}`;
}

/** Why a trigger has no due time while no runner is on. */
const notNow = ({ does }: TriggerView): string =>
  `not ${does === "poll" ? "polled" : "started"} (no ofs start process is running)`;

/** The longest a failed poll's reason is on the list's line; `--json` has the whole one. */
const REASON_CELLS = 60;

/** The last poll on the list's line: a failed one's reason on one line, cut with `…`. */
function lastPollText(poll: PollRecord | undefined): string {
  if (poll === undefined) return "never";
  if (poll.result !== "failed") return pollSummary(poll);
  const reason = (poll.reason ?? "").replace(/\s+/g, " ").trim();
  return `${poll.at}  failed: ${cutToWidth(reason, REASON_CELLS)}; ${counts(poll)}${askedText(poll)}`;
}

/** When the trigger is next due, short enough for the list's line. */
function dueText(trigger: TriggerView, polling: boolean, now: string): string {
  if (!polling) return notNow(trigger);
  if (trigger.nextDue === undefined) return "never";
  return `${trigger.nextDue}${trigger.nextDue <= now ? " (due now)" : ""}`;
}

/** Where a poll's items come from: its command, or what it looks for in the factory's log. */
function sourceText({ run, watch, landed }: TriggerView): string {
  if (landed !== undefined)
    return `checks merged changes: every one of high risk, one in ${landed.oneIn} of the others, within ${landed.days} day${landed.days === 1 ? "" : "s"}`;
  if (watch === undefined) return `run: ${run ?? ""}`;
  const { problems, grades, at, min, tasks, days } = watch;
  const what =
    problems === ANY_PROBLEM
      ? "any problem"
      : (problems ?? `tasks ${grades} failed`);
  return `watch: ${what}${at === undefined ? "" : ` at ${at}`}, ${min} in ${tasks} task${tasks === 1 ? "" : "s"} within ${days} day${days === 1 ? "" : "s"}`;
}

/** The source and limits of a poll, or that one task starts, and at which stage. */
function whatItDoes(trigger: TriggerView): string {
  const { does, claim, maxItems, maxOpen, stage } = trigger;
  const at = stage === undefined ? "" : `, stage ${stage}`;
  if (does === "task") return `starts one task${at}`;
  const open = maxOpen === undefined ? "" : `, maxOpen ${maxOpen}`;
  return `${sourceText(trigger)}; ${claim === undefined ? "" : `claim: ${claim}; `}maxItems ${maxItems ?? ""}${open}${at}`;
}

/** Which loop the automation is, and why it starts nothing now. */
function loopParts({ loop, waiting }: TriggerView): string[] {
  const parts = loop === undefined ? [] : [`${loop} loop`];
  return waiting === undefined
    ? parts
    : [...parts, `starts nothing: ${waiting}`];
}

/** A request to run it now that waits for a runner. */
const waitingText = ({ at, by }: NonNullable<TriggerView["asked"]>): string =>
  `asked for ${at}${by === undefined ? "" : ` by ${actorText(by)}`}, waiting for the runner`;

/** One trigger on one line, named `<factory>/<automation>` as `ofs triggers <automation>` heads it. */
function triggerLine(
  factory: string,
  trigger: TriggerView,
  polling: boolean,
  now: string,
): string {
  const poll = trigger.does === "poll";
  const parts = [
    `${factory}/${trigger.automation}`,
    `schedule ${trigger.schedule.join(", ")}`,
    `(${whatItDoes(trigger)})`,
    ...loopParts(trigger),
    `last ${poll ? "poll" : "start"}: ${lastPollText(trigger.lastPoll)}`,
  ];
  if (trigger.asked !== undefined) parts.push(waitingText(trigger.asked));
  if (trigger.failedInRow > 0) parts.push(failedText(trigger));
  parts.push(`next due: ${dueText(trigger, polling, now)}`);
  return parts.join("  ");
}

/** How often in a row the trigger failed, "at least" when every kept run failed. */
function failedText(trigger: TriggerView): string {
  const n = trigger.failedInRow;
  const atLeast = trigger.failedInRowAtLeast ? "at least " : "";
  return `failed ${atLeast}${n} ${trigger.does === "poll" ? "poll" : "start"}${n === 1 ? "" : "s"} in a row`;
}

/** Only the triggers whose last run failed, and only the factories that have one. */
function onlyFailed(view: TriggersView): TriggersView {
  const factories = view.factories
    .map((f) => ({
      ...f,
      triggers: f.triggers.filter((t) => t.lastPoll?.result === "failed"),
    }))
    .filter((f) => f.triggers.length > 0);
  return { ...view, factories };
}

/** As the list, one line per failed trigger; the notes go to standard error, as the list's does. */
function printFailed(io: CliIO, view: TriggersView): void {
  if (!view.polling) io.stderr(`${NOT_POLLED}\n`);
  if (view.factories.length === 0) {
    io.stderr(`${NONE_FAILED}\n`);
    return;
  }
  const out = view.factories.flatMap((f) =>
    f.triggers.map((t) =>
      triggerLine(f.factory.name, t, view.polling, view.now),
    ),
  );
  io.stdout(`${out.join("\n")}\n`);
}

function printList(io: CliIO, view: TriggersView): void {
  if (view.factories.length === 0) {
    io.stdout(
      "no factory is registered; register one with: ofs register <path>\n",
    );
    return;
  }
  // On standard error, so that every line of standard output is one trigger (or a factory's note).
  if (!view.polling) io.stderr(`${NOT_POLLED}\n`);
  const out: string[] = [];
  for (const f of view.factories) {
    if (f.problem !== undefined)
      out.push(`${f.factory.name}: triggers not read: ${f.problem}`);
    else if (f.triggers.length === 0)
      out.push(
        `${f.factory.name}: no poll trigger or schedule fires by itself`,
      );
    else
      for (const t of f.triggers)
        out.push(triggerLine(f.factory.name, t, view.polling, view.now));
  }
  io.stdout(`${out.join("\n")}\n`);
}

function printPolls(io: CliIO, view: TriggerPollsView): void {
  const out: string[] = [];
  if (!view.polling) out.push(NOT_POLLED);
  const t = view.trigger;
  out.push(
    `${view.factory.name}/${t.automation}  schedule ${t.schedule.join(", ") || "none"}  (${t.does === "poll" ? sourceText(t) : whatItDoes(t)})`,
    ...loopParts(t),
    dueLine(t, view.polling, view.now),
  );
  if (t.asked !== undefined) out.push(waitingText(t.asked));
  const one = t.does === "poll" ? "poll" : "start";
  if (view.polls.length === 0) out.push(`no ${one}s yet`);
  else {
    out.push(
      `last ${view.polls.length} of ${view.total} ${one}${view.total === 1 ? "" : "s"}, newest first:`,
    );
    for (const poll of view.polls)
      out.push(`  ${pollSummary(poll)}`, ...pollItems(poll, "    "));
  }
  io.stdout(`${out.join("\n")}\n`);
}

/** `--limit`: a whole number of at least 1, or undefined when it is not one. */
function limitOf(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const n = Number(text);
  return /^\d+$/.test(text) && n >= 1 ? n : Number.NaN;
}

async function chosen(
  context: CliContext,
  home: ReadHome,
  factory: string | undefined,
): Promise<RegisteredFactory | undefined> {
  if (factory === undefined) return undefined;
  return selectFactory({
    factory,
    env: home.env,
    cwd: context.options.cwd ?? process.cwd(),
  });
}

/** Why the arguments cannot be run, or undefined when they can. */
function usageProblem(
  automation: string | undefined,
  opts: TriggersFlags,
): string | undefined {
  if (opts.failed === true && automation !== undefined)
    return `--failed cannot be combined with an automation (${automation}): --failed lists every trigger whose last run failed; use one or the other`;
  if (Number.isNaN(limitOf(opts.limit)))
    return `--limit takes a whole number of at least 1, not ${opts.limit ?? ""}`;
  return undefined;
}

/** Prints what the arguments ask for and returns the exit code. */
async function show(
  io: CliIO,
  home: ReadHome,
  automation: string | undefined,
  opts: TriggersFlags,
  only: RegisteredFactory | undefined,
): Promise<number> {
  if (opts.failed === true) {
    const view = onlyFailed(await listTriggers(home, only));
    if (opts.json === true) json(io, view);
    else printFailed(io, view);
    return view.factories.length > 0 ? EXIT.failed : EXIT.ok;
  }
  if (automation === undefined) {
    const view = await listTriggers(home, only);
    if (opts.json === true) json(io, view);
    else printList(io, view);
    return EXIT.ok;
  }
  const options: TriggerPollsOptions = {};
  if (only !== undefined) options.only = only;
  const limit = limitOf(opts.limit);
  if (limit !== undefined) options.limit = limit;
  const view = await triggerPolls(home, automation, options);
  if (opts.json === true) json(io, view);
  else printPolls(io, view);
  return EXIT.ok;
}

export async function triggersAction(
  context: CliContext,
  automation: string | undefined,
  opts: TriggersFlags,
): Promise<void> {
  const { io } = context;
  const problem = usageProblem(automation, opts);
  if (problem !== undefined) {
    io.stderr(`error: ${problem}\n`);
    context.setExitCode(EXIT.usage);
    return;
  }
  const readOptions: ReadHomeOptions = {
    env: context.options.env ?? process.env,
  };
  const now = context.options.runtime?.now;
  if (now !== undefined) readOptions.now = now;
  const home = openReadHome(readOptions);
  try {
    const only = await chosen(context, home, opts.factory);
    context.setExitCode(await show(io, home, automation, opts, only));
  } catch (error) {
    if (error instanceof NoSuchTriggerError) {
      io.stderr(`error: ${error.message}\n`);
      context.setExitCode(EXIT.usage);
      return;
    }
    const { reportError } = await import("../report-error.js");
    context.setExitCode(reportError(io, error));
  } finally {
    home.close();
  }
}
