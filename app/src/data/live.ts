/**
 * The page's one event source, on the server's live stream (`/api/live`): whether the page hears of
 * changes, and which data each message makes stale, as keys (`stale.ts`).
 */
import { z } from "zod";
import type { Ask } from "./reads.ts";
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
/** How long the page's first reads wait for a stream that neither begins nor fails. */
const READS_WAIT_MS = 1000;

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

/** Whether an event can change a proposal: its own, a gate's of a task of one, or a task's end. */
const ofProposals = (type: string) =>
  ENDED.has(type) ||
  type.startsWith("improvement.") ||
  type.startsWith("gate.");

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
  if (ENDED.has(type)) keys.push({ factory, kind: "ends" });
  if (ofProposals(type)) keys.push({ factory, kind: "proposals" });
  return keys;
}

/**
 * Holds the page's reads until its stream has begun. The server tells of every event from the
 * stream's `hello` on, so an answer that is asked for after it misses nothing and is asked for
 * once.
 */
export interface FirstReads {
  /** Whether reads are let through. */
  readonly begun: () => boolean;
  readonly begin: () => void;
  /** Asks now when reads have begun, else as soon as they do. */
  readonly held: (ask: Ask) => Ask;
}

export function firstReads(): FirstReads {
  let begun = false;
  const waiting: (() => void)[] = [];
  return {
    begun: () => begun,
    begin: () => {
      begun = true;
      for (const go of waiting.splice(0)) go();
    },
    held: (ask) => async (path) => {
      if (!begun) await new Promise<void>((go) => waiting.push(go));
      return ask(path);
    },
  };
}

/**
 * Follows the stream until the function it returns is called. The page's reads begin with the
 * stream; when it fails or is late they begin without it, and are made again once it is there.
 */
export function followLive(options: {
  readonly openStream: OpenStream;
  readonly reads: FirstReads;
  readonly now: () => Date;
  readonly onState: (state: LiveState) => void;
  readonly onStale: (keys: readonly LiveKey[]) => void;
}): () => void {
  const { openStream, reads, now, onState, onStale } = options;
  let live = false;
  let stream: ReturnType<OpenStream> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const late = setTimeout(reads.begin, READS_WAIT_MS);

  const failed = () => {
    reads.begin();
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
      // What happened between a read and this connection is told by nobody.
      if (reads.begun()) onStale([EVERYTHING]);
      else reads.begin();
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
    stream.addEventListener("bench", (event) => {
      const changed = dataOf(event, Polls);
      if (changed !== undefined)
        onStale([{ factory: changed.factoryId, kind: "bench" }]);
    });
    stream.addEventListener("plans", (event) => {
      const changed = dataOf(event, Polls);
      if (changed !== undefined)
        onStale([{ factory: changed.factoryId, kind: "plans" }]);
    });
    // A factory became readable: which one, the message does not say.
    stream.addEventListener("factories", () => onStale([EVERYTHING]));
    stream.addEventListener("error", failed);
  }
  open();
  return () => {
    clearTimeout(late);
    clearTimeout(retry);
    stream?.close();
  };
}
