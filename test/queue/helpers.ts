/** A queue in a store of its own, with a clock the test sets, written as a person or as an agent. */
import { join } from "node:path";
import type { Actor } from "../../src/exec/actor.js";
import { Store } from "../../src/exec/store.js";
import { addDraft, commitDraft, discardDraft } from "../../src/queue/drafts.js";
import {
  addTask,
  type Done,
  moveTasks,
  type Target,
  type Where,
  type Writer,
} from "../../src/queue/edits.js";
import type { Facts } from "../../src/queue/facts.js";
import { addLane } from "../../src/queue/lanes.js";
import type { Queue, SomeContent } from "../../src/queue/model.js";
import { queueView } from "../../src/queue/view.js";
import {
  type ChangeKind,
  changeQueue,
  undoChange,
  type Writing,
  type Written,
} from "../../src/queue/write.js";
import { closeBeforeRemoval } from "../runtime/helpers.js";

const SAM: Actor = { kind: "person", name: "sam", via: "cli" };
const AGENT: Actor = { kind: "agent", name: "agent", via: "cli" };

/** Enough to start with. */
export const DETAILS: SomeContent = {
  request: "Do it",
  criteria: ["Given it, when it is done, then it is done"],
};

export function openQueue(dir: string) {
  let now = Date.parse("2026-12-26T10:00:00Z");
  const open = () => {
    const store = Store.open(
      { name: "shop", root: join(dir, "shop") },
      { env: { OFS_HOME: join(dir, "home") }, now: () => now },
    );
    closeBeforeRemoval(() => store.close());
    return store;
  };
  let store = open();
  const landed = new Set<string>();
  const begun = new Map<string, string>();
  const ended: Map<string, { id: string; state: "failed" | "cancelled" }> =
    new Map();
  const facts: Facts = {
    tickets: landed,
    pulls: new Set(),
    begun,
    ended,
    slots: 2,
    here: "this-machine",
  };
  let ids = 0;

  const writing = (session?: string, from?: number): Writing => ({
    store,
    actor: session === undefined ? SAM : AGENT,
    session,
    from: from ?? (session === undefined ? undefined : store.queue.version()),
    facts,
  });
  const act = (
    kind: ChangeKind,
    what: (queue: Queue, writer: Writer) => Done,
    session?: string,
    from?: number,
  ): Written => changeQueue(writing(session, from), kind, what);
  return {
    get store() {
      return store;
    },
    landed,
    begun,
    ended,
    facts,
    writing,
    act,
    /** The store closed and opened again, as another process finds it. */
    again: () => {
      store.close();
      store = open();
    },
    later: (ms: number) => {
      now += ms;
    },
    view: () => queueView(store, facts),
    lane: (name: string) =>
      act("add-lane", (queue) => addLane(queue, name, `l-${(ids += 1)}`)),
    draft: (name: string, session?: string) =>
      act(
        "new-draft",
        (queue) => addDraft(queue, name, null, `d-${(ids += 1)}`),
        session,
      ),
    add: (
      key: string,
      where: Where,
      given: SomeContent = DETAILS,
      session?: string,
    ) =>
      act(
        "add",
        (queue, writer) =>
          addTask(
            queue,
            writer,
            key,
            { ...given, title: given.title ?? `Task ${key}` },
            where,
          ),
        session,
      ),
    move: (keys: string[], target: Target) =>
      act("move", (queue) => moveTasks(queue, keys, target)),
    commit: (name: string, where: { lane?: string; front?: boolean }) =>
      act("commit", (queue, writer) => commitDraft(queue, writer, name, where)),
    discard: (name: string) =>
      act("discard-draft", (queue, writer) =>
        discardDraft(queue, writer, name),
      ),
    undo: (seq: number | null) => undoChange(writing(), seq ?? 0),
  };
}

type Open = ReturnType<typeof openQueue>;

/** The keys of a lane, of the Backlog or of a draft. */
export function keysIn(queue: Open, name: string): string[] {
  const view = queue.view();
  if (name === "Backlog") return view.backlog;
  if (name === "pool") return view.pool?.tasks ?? [];
  return (
    [...view.lanes, ...view.drafts].find((one) => one.name === name)?.tasks ??
    []
  );
}

export function taskIn(queue: Open, key: string) {
  const task = queue.view().tasks.find((one) => one.key === key);
  if (task === undefined) throw new Error(`no task ${key}`);
  return task;
}
