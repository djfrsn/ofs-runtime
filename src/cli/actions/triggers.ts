/**
 * The work of `ofs triggers`; `src/cli/commands/start.ts` declares the command. It opens
 * `$OFS_HOME` read-only (`ReadHome`): it never runs a poll, starts no task and writes no store.
 */
import type { PollRecord } from "../../exec/poll-types.js";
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
import { cutToWidth } from "../text-width.js";

export interface TriggersFlags {
  factory?: string;
  limit?: string;
  json?: boolean;
}

const NOT_POLLED =
  "no ofs start process is running: the triggers are not being polled (start one with: ofs start)";

/** The counts of a poll, as `ofs start` names them. */
function counts(poll: PollRecord): string {
  return `${poll.items} item${poll.items === 1 ? "" : "s"}, ${poll.new} new, ${poll.started.length} started, ${poll.held.length} held, ${poll.refused.length} refused`;
}

/** A poll on one line: its time, its result and its counts. */
function pollSummary(poll: PollRecord): string {
  const result =
    poll.result === "failed" ? `failed: ${poll.reason ?? ""}` : "ok";
  return `${poll.at}  ${result}; ${counts(poll)}`;
}

/** What the poll started, held and refused, a line each, indented. */
function pollItems(poll: PollRecord, indent: string): string[] {
  const out: string[] = [];
  if (poll.started.length > 0)
    out.push(
      `${indent}started ${poll.started.map((s) => `${s.taskId} (${s.key})`).join(", ")}`,
    );
  if (poll.held.length > 0) out.push(`${indent}held ${poll.held.join(", ")}`);
  for (const r of poll.refused)
    out.push(`${indent}refused ${r.key}: ${r.reason}`);
  return out;
}

function dueLine(trigger: TriggerView, polling: boolean, now: string): string {
  if (!polling) return "next due: not polled (no ofs start process is running)";
  if (trigger.nextDue === undefined)
    return "next due: never (no time of its schedule comes)";
  return `next due: ${trigger.nextDue}${trigger.nextDue <= now ? " (due now)" : ""}`;
}

/** The longest a failed poll's reason is on the list's line; `--json` has the whole one. */
const REASON_CELLS = 60;

/** The last poll on the list's line: a failed one's reason on one line, cut with `…`. */
function lastPollText(poll: PollRecord | undefined): string {
  if (poll === undefined) return "never";
  if (poll.result !== "failed") return pollSummary(poll);
  const reason = (poll.reason ?? "").replace(/\s+/g, " ").trim();
  return `${poll.at}  failed: ${cutToWidth(reason, REASON_CELLS)}; ${counts(poll)}`;
}

/** When the trigger is next due, short enough for the list's line. */
function dueText(trigger: TriggerView, polling: boolean, now: string): string {
  if (!polling) return "not polled (no ofs start process is running)";
  if (trigger.nextDue === undefined) return "never";
  return `${trigger.nextDue}${trigger.nextDue <= now ? " (due now)" : ""}`;
}

/** One trigger on one line, named `<factory>/<automation>` as `ofs triggers <automation>` heads it. */
function triggerLine(
  factory: string,
  trigger: TriggerView,
  polling: boolean,
  now: string,
): string {
  const stage = trigger.stage === undefined ? "" : `, stage ${trigger.stage}`;
  return [
    `${factory}/${trigger.automation}`,
    `schedule ${trigger.schedule.join(", ")}`,
    `(run: ${trigger.run}; maxItems ${trigger.maxItems}${stage})`,
    `last poll: ${lastPollText(trigger.lastPoll)}`,
    `next due: ${dueText(trigger, polling, now)}`,
  ].join("  ");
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
      out.push(`${f.factory.name}: no poll triggers`);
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
    `${view.factory.name}/${t.automation}  schedule ${t.schedule.join(", ")}  (run: ${t.run})`,
    dueLine(t, view.polling, view.now),
  );
  if (view.polls.length === 0) out.push("no polls yet");
  else {
    out.push(
      `last ${view.polls.length} of ${view.total} poll${view.total === 1 ? "" : "s"}, newest first:`,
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

export async function triggersAction(
  context: CliContext,
  automation: string | undefined,
  opts: TriggersFlags,
): Promise<void> {
  const { io } = context;
  const limit = limitOf(opts.limit);
  if (limit !== undefined && Number.isNaN(limit)) {
    io.stderr(
      `error: --limit takes a whole number of at least 1, not ${opts.limit ?? ""}\n`,
    );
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
    if (automation === undefined) {
      const view = await listTriggers(home, only);
      if (opts.json === true) json(io, view);
      else printList(io, view);
    } else {
      const options: TriggerPollsOptions = {};
      if (only !== undefined) options.only = only;
      if (limit !== undefined) options.limit = limit;
      const view = await triggerPolls(home, automation, options);
      if (opts.json === true) json(io, view);
      else printPolls(io, view);
    }
    context.setExitCode(EXIT.ok);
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
