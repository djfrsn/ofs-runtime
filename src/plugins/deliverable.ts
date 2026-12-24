/**
 * What of a factory's log can be delivered to a plugin (docs/plugins.md, "Deliveries"): the
 * published events after a cursor, with those that cannot be published marked as skipped. The
 * runner delivers from it and `ofs plugin doctor` counts from it, so the two agree.
 *
 * The projection reads nothing of an event a newer runtime wrote. For a delivery to a pull request
 * that would lose one revision, so the revisions of a task's deliveries are counted here from its
 * whole log, the skipped ones included.
 */
import { z } from "zod";
import type { EventOf } from "../exec/events.js";
import { versionOf } from "../published/events.js";
import {
  readDeliverable,
  type PublishedEntry,
  type ReadPublishedOptions,
  type SkippedEntry,
} from "../published/read.js";
import type { RegisteredFactory } from "../registry/config.js";
import { openReadHome } from "../runtime/read.js";

type Source = EventOf<"deliver.pull_request">;

/** Which delivery an event is; undefined when an earlier one does not say its pull request. */
interface Counted {
  readonly source: Source;
  readonly delivery: { id: string; revision: number } | undefined;
}

/** All that is read of a payload that a newer runtime may have written. */
const toPullRequest = z.object({ url: z.string() });

/** Each delivery of one task, by the id of its published event. `sources` is in log order. */
function countDeliveries(sources: readonly Source[]): Map<string, Counted> {
  const counted = new Map<string, Counted>();
  const last = new Map<string, { id: string; revision: number }>();
  let known = true;
  for (const source of sources) {
    const id = `task.delivered/${versionOf("task.delivered")}/${source.id}`;
    const read = toPullRequest.safeParse(source.payload);
    known &&= read.success;
    if (!known || !read.success) {
      counted.set(id, { source, delivery: undefined });
      continue;
    }
    const before = last.get(read.data.url);
    const delivery = {
      id: before?.id ?? id,
      revision: (before?.revision ?? 0) + 1,
    };
    last.set(read.data.url, delivery);
    counted.set(id, { source, delivery });
  }
  return counted;
}

/** The entry with its delivery as counted, or skipped when that is not known. */
function withDelivery(
  entry: PublishedEntry | SkippedEntry,
  counted: ReadonlyMap<string, Counted>,
): PublishedEntry | SkippedEntry {
  if (!("event" in entry) || entry.event.type !== "task.delivered")
    return entry;
  const found = counted.get(entry.event.id);
  if (found === undefined) return entry;
  const { source, delivery } = found;
  const { cursor, event } = entry;
  if (delivery !== undefined) return { cursor, event: { ...event, delivery } };
  const { id, type, seq } = source;
  const reason =
    "the log does not hold the pull request of an earlier delivery of the task";
  return { cursor, skipped: { id, type, seq, reason } };
}

/** The entries after a cursor, at most `limit`, in the order of the log. */
export function readDue(
  factory: RegisteredFactory,
  options: ReadPublishedOptions,
): Array<PublishedEntry | SkippedEntry> {
  const entries = readDeliverable(factory, options);
  const tasks = new Set(
    entries.flatMap((entry) =>
      "event" in entry && entry.event.type === "task.delivered"
        ? [entry.event.task.id]
        : [],
    ),
  );
  if (tasks.size === 0) return entries;
  const home = openReadHome({ env: options.env ?? process.env });
  try {
    const store = home.store(factory);
    const counted = new Map(
      [...tasks].flatMap((task) => [
        ...countDeliveries(store.eventsOf(task, ["deliver.pull_request"])),
      ]),
    );
    return entries.map((entry) => withDelivery(entry, counted));
  } finally {
    home.close();
  }
}

/** Which of these ids are tasks of the factory. */
export function knownTasks(
  factory: RegisteredFactory,
  ids: readonly string[],
  env: NodeJS.ProcessEnv,
): ReadonlySet<string> {
  if (ids.length === 0) return new Set();
  const home = openReadHome({ env });
  try {
    const store = home.storeOrNone(factory);
    return new Set(ids.filter((id) => store?.getTask(id) !== undefined));
  } finally {
    home.close();
  }
}

/** How many events after a cursor can be delivered; `limit` stands for that many or more. */
export function countDue(
  factory: RegisteredFactory,
  options: ReadPublishedOptions,
): number {
  let count = 0;
  let read = options;
  // Skipped events fill a read too, so one read may not reach the events after them.
  while (count < options.limit) {
    const entries = readDue(factory, read);
    const last = entries.at(-1);
    if (last === undefined) break;
    count += entries.filter((entry) => "event" in entry).length;
    read = { ...read, after: last.cursor };
  }
  return Math.min(count, options.limit);
}
