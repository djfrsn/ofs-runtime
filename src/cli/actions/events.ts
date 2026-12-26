/**
 * The work of `ofs events published`; `src/cli/commands/log.ts` declares the command. It opens
 * the factory's store read-only and answers no gate, so it runs inside an agent session too.
 */
import {
  PUBLISHED_TYPES,
  type PublishedEvent,
} from "../../published/events.js";
import {
  type PublishedEntry,
  readPublished,
  type ReadPublishedOptions,
} from "../../published/read.js";
import { selectFactory, type SelectOptions } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { taskName } from "../shared.js";

export interface PublishedFlags {
  factory?: string;
  after?: string;
  type?: string[];
  limit: string;
  json?: boolean;
}

/** What the event says beside its type and its task. */
function detail(event: PublishedEvent): string {
  switch (event.type) {
    case "task.created": {
      const { via, automation } = event.started;
      const by = automation === undefined ? "" : ` by ${automation}`;
      return via === undefined ? "" : `started via ${via}${by}`;
    }
    case "task.delivered":
      return `${event.pullRequest.url} revision ${event.delivery.revision} at ${event.headCommit.slice(0, 12)} into ${event.targetBranch}`;
    case "task.ended":
      return `${event.outcome}${event.resolved ? ", resolved" : ""}`;
    case "gate.answered": {
      const { kind, name } = event.answeredBy;
      const who = name === undefined ? kind : `${name} (${kind})`;
      return `${event.stage}/${event.gate}: ${event.choice ?? "(own words, not published)"} by ${who}`;
    }
    case "gate.opened":
      return `${event.stage}/${event.gate} (experimental)`;
    case "task.paused":
      return `${event.how === "stop" ? "stopped" : "paused"} (experimental)`;
    case "task.resumed":
      return "(experimental)";
  }
}

function line({ cursor, event }: PublishedEntry): string {
  const { id, ticket, name } = event.task;
  return [
    event.time,
    event.type,
    taskName(id, ticket, name),
    detail(event),
    cursor,
  ]
    .filter((part) => part !== "")
    .join("  ");
}

/** Why the flags cannot be run, or undefined when they can. */
function usageProblem(opts: PublishedFlags): string | undefined {
  const limit = Number(opts.limit);
  if (!/^\d+$/.test(opts.limit) || !Number.isSafeInteger(limit) || limit < 1)
    return `--limit takes a whole number of at least 1, not ${opts.limit}`;
  const unknown = opts.type?.find(
    (type) => !PUBLISHED_TYPES.some((known) => known === type),
  );
  return unknown === undefined
    ? undefined
    : `${unknown} is not a published type; the types are ${PUBLISHED_TYPES.join(", ")}`;
}

export async function publishedAction(
  { io, options, setExitCode }: CliContext,
  opts: PublishedFlags,
): Promise<void> {
  const problem = usageProblem(opts);
  if (problem !== undefined) {
    io.stderr(`error: ${problem}\n`);
    setExitCode(EXIT.usage);
    return;
  }
  const env = options.env ?? process.env;
  const select: SelectOptions = { cwd: options.cwd ?? process.cwd(), env };
  if (opts.factory !== undefined) select.factory = opts.factory;
  const read: ReadPublishedOptions = { limit: Number(opts.limit), env };
  if (opts.after !== undefined) read.after = opts.after;
  if (opts.type !== undefined) read.types = opts.type;
  try {
    const entries = readPublished(await selectFactory(select), read);
    for (const entry of entries)
      io.stdout(`${opts.json ? JSON.stringify(entry) : line(entry)}\n`);
    // On standard error, so that every line of standard output is one event.
    const last = entries.at(-1);
    if (last !== undefined && entries.length === read.limit)
      io.stderr(
        `stopped at the limit of ${read.limit}; go on with: --after ${last.cursor}\n`,
      );
    setExitCode(EXIT.ok);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    setExitCode(reportError(io, error));
  }
}
