/**
 * Reading the published events of a factory (docs/published-events.md). They are derived from the
 * private log each time they are read, over a store opened read-only: nothing is written, here or
 * while a task runs.
 */
import type { OfsEvent } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { openReadHome } from "../runtime/read.js";
import { LookupError } from "../runtime/records.js";
import {
  PUBLISHED_TYPES,
  STABLE_TYPES,
  type PublishedEvent,
} from "./events.js";
import {
  PROJECTION_READS,
  projectTask,
  PUBLISHED_FROM,
  type UnpublishableEventError,
} from "./project.js";

/** A cursor that is not one of this factory's log (a usage error of the caller). */
export class CursorError extends LookupError {}

/** A published event and where a reader that has handled it goes on. */
export interface PublishedEntry {
  /** Opaque: give it back as `after`, and read nothing from it. */
  cursor: string;
  event: PublishedEvent;
}

/** A stored event that cannot be published, and why. */
export interface UnpublishableEvent {
  /** Of the private event, with its type and its number in the factory's log. */
  id: string;
  type: string;
  seq: number;
  reason: string;
}

/** What stands in the place of such an event for a reader that passes it over. */
export interface SkippedEntry {
  cursor: string;
  skipped: UnpublishableEvent;
}

export interface ReadPublishedOptions {
  /** The cursor of the last event the reader handled. Absent: from the start of the log. */
  after?: string;
  /**
   * Only these published types; one this runtime does not publish matches nothing. Absent: every
   * stable type, and no experimental one.
   */
  types?: readonly string[];
  /** At most this many events, at least 1. */
  limit: number;
  /** Environment that decides `$OFS_HOME`. Default `process.env`. */
  env?: NodeJS.ProcessEnv;
}

/** The place in the log and the event there, so that a cursor of another log is found out. */
function cursorOf(source: OfsEvent): string {
  return Buffer.from(`1:${source.seq}:${source.id}`).toString("base64url");
}

/** The place in the log `after` stands for; 0 without one. */
function placeOf(store: Store | undefined, after: string | undefined): number {
  if (after === undefined) return 0;
  const text = Buffer.from(after, "base64url").toString("utf8");
  const [, seq, id] = /^1:(\d+):(.+)$/.exec(text) ?? [];
  const row = id === undefined ? undefined : store?.rawEvent(id);
  if (row === undefined || row.seq !== Number(seq))
    throw new CursorError(
      `${JSON.stringify(after)} is not a cursor of this factory's published events; read without one to start from the first event`,
    );
  return row.seq;
}

/** Both reads below; `unpublishable` throws, or gives the entry that stands for such an event. */
function readEntries<T extends object>(
  factory: RegisteredFactory,
  options: ReadPublishedOptions,
  unpublishable: (error: UnpublishableEventError) => T,
): Array<PublishedEntry | T> {
  const { after, types = STABLE_TYPES, limit, env = process.env } = options;
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError(`limit is a whole number of at least 1, not ${limit}`);
  const home = openReadHome({ env });
  try {
    const store = home.storeOrNone(factory);
    const afterSeq = placeOf(store, after);
    const sources = PUBLISHED_TYPES.filter((type) =>
      types.includes(type),
    ).flatMap((type) => PUBLISHED_FROM[type]);
    // The store takes an empty list of types for every type.
    if (store === undefined || sources.length === 0) return [];
    const rows = store.rawEvents({ afterSeq, limit, types: sources });
    const last = rows.at(-1)?.seq ?? 0;
    const named = { id: factory.id, name: factory.name };
    const bySeq = new Map<number, PublishedEntry | T>();
    for (const taskId of new Set(rows.map((row) => row.taskId))) {
      // From the task's first event, because a later one takes its ticket, its delivery's
      // identity and its outcome from earlier ones.
      const events = store
        .eventsOf(taskId, PROJECTION_READS)
        .filter((event) => event.seq <= last);
      const projected = projectTask(named, events, (error) => {
        bySeq.set(error.event.seq, unpublishable(error));
      });
      for (const { source, event } of projected)
        bySeq.set(source.seq, { cursor: cursorOf(source), event });
    }
    return rows
      .map(({ seq }) => bySeq.get(seq))
      .filter((entry) => entry !== undefined);
  } finally {
    home.close();
  }
}

/**
 * The published events of `factory` after a cursor, in the order of its log, at most `limit`. A
 * factory that never ran has none. The order is total and never changes, an event appended later
 * comes after every earlier one, and a cursor holds for as long as the factory's log does. A
 * stored event that cannot be published is an error that names it.
 */
export function readPublished(
  factory: RegisteredFactory,
  options: ReadPublishedOptions,
): PublishedEntry[] {
  return readEntries<never>(factory, options, (error) => {
    throw error;
  });
}

/**
 * As `readPublished`, for deliveries to plugins: an event of the types read that cannot be
 * published has an entry in its place that says why, and the events after it follow. The caller
 * records what it passes over.
 */
export function readDeliverable(
  factory: RegisteredFactory,
  options: ReadPublishedOptions,
): Array<PublishedEntry | SkippedEntry> {
  return readEntries<SkippedEntry>(factory, options, ({ event, why }) => ({
    cursor: cursorOf(event),
    skipped: { id: event.id, type: event.type, seq: event.seq, reason: why },
  }));
}
