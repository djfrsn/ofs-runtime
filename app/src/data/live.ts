/**
 * The page's one event source, on the server's live stream (`/api/live`): whether the page hears of
 * changes, and which data each message makes stale, as keys (`stale.ts`).
 */
import { z } from "zod";
import { EVERYTHING, type LiveKey } from "./stale.ts";

/** What this page needs of an `EventSource`; a test and the workbench give one of their own. */
export type OpenStream = () => EventTarget & {
  readonly readyState: number;
  close(): void;
};

/** Whether the page hears of changes. Of the page's stream only: the runner is another matter. */
export type LiveState =
  /** Not since the page was opened. */
  | { readonly kind: "never" }
  | { readonly kind: "live" }
  | { readonly kind: "paused"; readonly since: Date };

/** An `EventSource` that has given up; one that only lost its connection opens it again itself. */
const CLOSED = 2;
/** Until a stream that gave up is opened anew. */
const RETRY_MS = 3000;

/** The messages of the stream (`LiveAppend`, `LiveTurnChange` and `LivePolls` in src/ui/server/api-types.ts). */
const Append = z.object({
  factoryId: z.string(),
  taskId: z.string(),
  type: z.string(),
});
const Turn = z.object({ factoryId: z.string(), taskId: z.string() });
const Polls = z.object({ factoryId: z.string() });

/** The data of a message, or `undefined` for one this page cannot read. */
function dataOf<T>(event: Event, schema: z.ZodType<T>): T | undefined {
  if (!(event instanceof MessageEvent)) return undefined;
  try {
    return schema.parse(JSON.parse(String(event.data)));
  } catch {
    return undefined;
  }
}

const ENDED = new Set(["task.completed", "task.failed", "task.cancelled"]);

/** What an event of a task makes stale. */
function keysOfEvent(event: z.infer<typeof Append>): LiveKey[] {
  const { factoryId: factory, taskId, type } = event;
  const keys: LiveKey[] = [
    { factory, kind: "tasks" },
    { factory, kind: `task:${taskId}` },
  ];
  // A task that is cancelled or that ends takes its open gates with it.
  if (type.startsWith("gate.") || type.startsWith("task."))
    keys.push({ factory, kind: "gates" });
  // No event tells of a proposal; the tasks it is made from are the nearest there is.
  if (ENDED.has(type)) keys.push({ factory, kind: "proposals" });
  return keys;
}

/** Follows the stream until the function it returns is called. */
export function followLive(options: {
  readonly openStream: OpenStream;
  readonly now: () => Date;
  readonly onState: (state: LiveState) => void;
  readonly onStale: (keys: readonly LiveKey[]) => void;
}): () => void {
  const { openStream, now, onState, onStale } = options;
  let live = false;
  let stream: ReturnType<OpenStream> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const failed = () => {
    // Never connected stays that; what was paused stays paused since then.
    if (live) onState({ kind: "paused", since: now() });
    live = false;
    if (stream?.readyState !== CLOSED) return;
    stream.close();
    retry = setTimeout(open, RETRY_MS);
  };
  function open(): void {
    stream = openStream();
    stream.addEventListener("hello", () => {
      live = true;
      onState({ kind: "live" });
      // What happened before the connection is told by nobody.
      onStale([EVERYTHING]);
    });
    stream.addEventListener("append", (event) => {
      const append = dataOf(event, Append);
      if (append !== undefined) onStale(keysOfEvent(append));
    });
    stream.addEventListener("turn", (event) => {
      const turn = dataOf(event, Turn);
      if (turn !== undefined)
        onStale([{ factory: turn.factoryId, kind: `turn:${turn.taskId}` }]);
    });
    stream.addEventListener("polls", (event) => {
      const polls = dataOf(event, Polls);
      if (polls !== undefined)
        onStale([{ factory: polls.factoryId, kind: "polls" }]);
    });
    stream.addEventListener("plugins", (event) => {
      const changed = dataOf(event, Polls);
      if (changed !== undefined)
        onStale([{ factory: changed.factoryId, kind: "plugins" }]);
    });
    // A factory became readable: which one, the message does not say.
    stream.addEventListener("factories", () => onStale([EVERYTHING]));
    stream.addEventListener("error", failed);
  }
  open();
  return () => {
    clearTimeout(retry);
    stream?.close();
  };
}
