/**
 * The one way the queue of a factory is written: a change is worked out on what the store holds at
 * that moment, in one transaction, refused when it rests on an older state, and kept with who made
 * it and what each field was before and after.
 */
import type { Actor } from "../exec/actor.js";
import { RUNTIME_ACTOR, actorText } from "../exec/actor.js";
import type { QueueChange } from "../exec/queue-record.js";
import type { Store } from "../exec/store.js";
import type { Done, Writer } from "./edits.js";
import { type Facts, observe } from "./facts.js";
import {
  diffsOf,
  type Fields,
  fieldsOf,
  flat,
  type Queue,
  QueueError,
  queueOf,
} from "./model.js";
import { settle } from "./order.js";
import { noteSaved } from "./rests.js";
import { whyStop } from "./stop.js";
import { undo } from "./undo.js";

/** How long a draft is marked as written after the last write of an agent's session. */
const EDITING_MS = 120_000;

/** What was done, in one word for the record. */
export type ChangeKind =
  | "add"
  | "set"
  | "restore"
  | "move"
  | "put-back"
  | "drop"
  | "pause"
  | "resume"
  | "slots"
  | "add-lane"
  | "rename-lane"
  | "order-lanes"
  | "delete-lane"
  | "new-draft"
  | "rename-draft"
  | "discard-draft"
  | "commit"
  | "import"
  | "undo";

/** Who writes, on what, and what is known beside the store. */
export interface Writing {
  store: Store;
  actor: Actor;
  /** The agent's session that writes; absent for a person. */
  session?: string | undefined;
  /** The version the writer read. */
  from?: number | undefined;
  facts: Facts;
}

export interface Written {
  /** The version of the queue now: what the next write names. */
  version: number;
  /** The number of the change; `null` when everything was so already and nothing was recorded. */
  change: number | null;
  summary: string;
  moved: string[];
  notes: string[];
  order?: string[];
}

/** Something was changed since the version a write rests on. */
export class QueueChangedError extends QueueError {}

export const editingNow = (store: Store) =>
  store.queue.editing(store.now() - EDITING_MS);

/** One change in one line: its number, when, who and what. */
export const changeLine = ({ seq, at, actor, summary }: QueueChange): string =>
  `${seq}  ${new Date(at).toISOString()}  ${actorText(actor)}  ${summary}`;

/** Refuses a write that rests on an older state than the store has. */
function assertNewest(w: Writing, kind: ChangeKind | "seen"): void {
  const { store, from, session } = w;
  const version = store.queue.version();
  if (from === undefined) {
    // These rest on nothing that is there.
    const restsOnNothing = ["new-draft", "import", "seen"].includes(kind);
    if (session === undefined || restsOnNothing) return;
    throw new QueueError(
      `a write by an agent names the version it read: add --from ${version} if that is what you read (ofs queue list, or the answer to your last write, says it)`,
    );
  }
  if (!Number.isSafeInteger(from) || from < 0 || from > version)
    throw new QueueError(
      `--from is a version of the queue, and the newest is ${version}`,
    );
  const since = store.queue.changes(from).filter(({ aside }) => !aside);
  if (since.length === 0) return;
  throw new QueueChangedError(
    `nothing was changed: this rests on version ${from}, and since then\n${since.map((one) => `  ${changeLine(one)}`).join("\n")}\nread it again (ofs queue list, or ofs queue draft show) and give --from ${version}`,
  );
}

/** Records what the facts say, so that a change starts from what is true. Inside a transaction. */
export function noteFacts(w: Pick<Writing, "store" | "facts">): Queue {
  const { store, facts } = w;
  const before = fieldsOf(store.queue.fields());
  const queue = queueOf(before);
  const old = flat(queue);
  const found = observe(queue, facts);
  const diffs = diffsOf(old, flat(queue));
  if (diffs.length === 0) return queue;
  const text = found.map((key) => `${key} ${queue.tasks.get(key)?.state}`);
  store.queue.add(
    {
      actor: RUNTIME_ACTOR,
      kind: "found",
      summary:
        text.length === 0
          ? `gave the lanes their part of ${queue.total} slots`
          : `found ${text.join(", ")}`,
      diffs,
      aside: true,
      undoes: null,
    },
    store.now(),
  );
  return queue;
}

/**
 * Pauses the queue when what it started last says that starting does not help (`stop.ts`); gives the
 * reason when it did. One that is paused already stays as it is. The change makes older writes
 * stale: whoever resumes the queue has seen why it stopped.
 */
export function stopQueue(store: Store): string | undefined {
  if (store.queue.version() === 0) return undefined;
  return store.transaction(() => {
    const queue = queueOf(fieldsOf(store.queue.fields()));
    if (queue.paused) return undefined;
    const why = whyStop(store, queue.resumed ?? 0);
    if (why === undefined) return undefined;
    const before = flat(queue);
    Object.assign(queue, { paused: true, stopped: why });
    store.queue.add(
      {
        actor: RUNTIME_ACTOR,
        kind: "stop",
        summary: `stopped the queue: ${why}`,
        diffs: diffsOf(before, flat(queue)),
        aside: false,
        undoes: null,
      },
      store.now(),
    );
    return why;
  });
}

interface Kept {
  kind: ChangeKind | "seen";
  aside: boolean;
  undoes?: number;
}

/** What failed or was cancelled before a task was queued says nothing of it: it can start. */
function forgetEnded(before: Fields, next: Queue, { ended }: Facts): void {
  for (const [key, task] of next.tasks) {
    if (task.state !== "queued") continue;
    if (before.get(`task:${key}`)?.get("state") === "queued") continue;
    next.tasks.set(key, { ...task, past: ended.get(key)?.id ?? null });
  }
}

/** Keeps `next` and what `done` says of it, where it differs from `before`. */
function keep(
  w: Writing,
  before: Fields,
  next: Queue,
  done: Done,
  kept: Kept,
): Written {
  const { store, actor } = w;
  const named = done.moved ?? [];
  forgetEnded(before, next, w.facts);
  if (kept.kind === "import" || kept.kind === "undo") observe(next, w.facts);
  // What a change is taken back to rests on what it rested on then.
  if (kept.kind !== "undo") noteSaved(store, before, next, w.facts, done.saved);
  const moved = [...new Set([...named, ...settle(next)])];
  const diffs = diffsOf(before, flat(next));
  const more = moved.filter((key) => !named.includes(key));
  const summary =
    more.length === 0
      ? done.summary
      : `${done.summary}; ${more.join(", ")} moved with it`;
  const change =
    diffs.length === 0
      ? null
      : store.queue.add(
          {
            actor,
            kind: kept.kind,
            summary,
            diffs,
            aside: kept.aside,
            undoes: kept.undoes ?? null,
          },
          store.now(),
        );
  const written: Written = {
    version: store.queue.version(),
    change,
    summary: change === null ? "nothing to change: it is so already" : summary,
    moved,
    notes: done.notes ?? [],
  };
  if (done.order !== undefined) written.order = done.order;
  return written;
}

/** Marks the draft as written by the agent's session, or a closed one as written by nobody. */
function noteEditing(w: Writing, { draft, task }: Done, next: Queue): void {
  const { store, session } = w;
  const at = store.now();
  if (draft !== undefined && session !== undefined) {
    // A write of no task, as a move, leaves the one written before it marked.
    const last = editingNow(store).find(
      (one) => one.draft === draft.id && one.session === session,
    )?.task;
    const isThere = last != null && next.tasks.get(last)?.removed === null;
    store.queue.mark(
      {
        draft: draft.id,
        session,
        task: task ?? (isThere ? last : null),
        at,
      },
      at - EDITING_MS,
    );
  }
  for (const one of editingNow(store))
    if (
      !next.drafts.some(
        ({ id, committed }) => id === one.draft && committed === null,
      )
    )
      store.queue.unmark(one.draft);
}

/** Makes one change of the queue. */
export function changeQueue(
  w: Writing,
  kind: ChangeKind,
  act: (queue: Queue, writer: Writer) => Done,
): Written {
  const { store, session } = w;
  return store.transaction(() => {
    assertNewest(w, kind);
    const queue = noteFacts(w);
    const before = flat(queue);
    const done = act(queue, {
      session,
      editing: editingNow(store),
      now: store.now(),
    });
    const written = keep(w, before, queue, done, { kind, aside: false });
    noteEditing(w, done, queue);
    return written;
  });
}

/** Takes one change back, once. */
export function undoChange(w: Writing, seq: number): Written {
  const { store } = w;
  return store.transaction(() => {
    assertNewest(w, "undo");
    const change = store.queue.change(seq);
    if (change === undefined) throw new QueueError(`no change ${seq}`);
    const by = store.queue.undoneBy(seq);
    if (by !== undefined)
      throw new QueueError(`change ${seq} was taken back by change ${by}`);
    const queue = noteFacts(w);
    const before = flat(queue);
    const { queue: back, done } = undo(queue, change);
    return keep(w, before, back, done, {
      kind: "undo",
      aside: false,
      undoes: seq,
    });
  });
}

/**
 * Marks a draft as seen. No write is refused for it: it changes nothing that was planned. With the
 * version that was read, it is refused when something was written since, which nobody has seen.
 */
export function markSeen(w: Writing, act: (queue: Queue) => Done): Written {
  return w.store.transaction(() => {
    assertNewest(w, "seen");
    const queue = noteFacts(w);
    return keep(w, flat(queue), queue, act(queue), {
      kind: "seen",
      aside: true,
    });
  });
}

/** Ends the mark of an agent's session on a draft: it is done with it. */
export function endEditing(
  w: Writing,
  draftOf: (queue: Queue) => { id: string; name: string },
): Written {
  const { store, session, actor } = w;
  if (session === undefined)
    throw new QueueError(
      "only the agent that writes a draft says that it is done; the mark also ends two minutes after its last write",
    );
  return store.transaction(() => {
    const draft = draftOf(queueOf(fieldsOf(store.queue.fields())));
    const mine = editingNow(store).find(
      (one) => one.draft === draft.id && one.session === session,
    );
    store.queue.unmark(draft.id, session);
    const summary = `done with the draft ${draft.name}`;
    const change =
      mine === undefined
        ? null
        : store.queue.add(
            {
              actor,
              kind: "done",
              summary,
              // The mark itself is no field of the queue: it lapses by the clock.
              diffs: [],
              aside: true,
              undoes: null,
            },
            store.now(),
          );
    return {
      version: store.queue.version(),
      change,
      summary:
        change === null
          ? `the draft ${draft.name} was not being written`
          : summary,
      moved: [],
      notes: [],
    };
  });
}
