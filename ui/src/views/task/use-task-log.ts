/**
 * The task's log, page by page, kept in the page and only ever added to. It reads through
 * `useResource` on a cursor (`/events?after=<cursor>&limit=1000`): each page moves the cursor to
 * its `next`, and once the log is read the same address is asked again on every new event of this
 * task in the feed, so new events come in without reloading what is shown. Events already held
 * keep their identity, so nothing drawn from them is drawn again and nothing the reader opened
 * closes.
 */
import { useEffect, useState } from "react";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { eventsPageSchema } from "./schema.ts";

/** Events asked for in one page; the server allows up to this many. */
const PAGE = 1000;

export interface TaskLog {
  readonly events: readonly EventView[];
  /** The events of the log as the server last counted them. */
  readonly total: number;
  /** Every page of the log as it was has been read. */
  readonly done: boolean;
  /** Why a page could not be read, when one could not. */
  readonly error: string | null;
}

interface Held {
  readonly events: readonly EventView[];
  readonly ids: ReadonlySet<string>;
}

const EMPTY: Held = { events: [], ids: new Set() };

/** Adds the events not held yet, in order; the same object when there is nothing new. */
function withNew(held: Held, events: readonly EventView[]): Held {
  const fresh = events.filter((event) => !held.ids.has(event.id));
  if (fresh.length === 0) return held;
  const ids = new Set(held.ids);
  for (const event of fresh) ids.add(event.id);
  return { events: [...held.events, ...fresh], ids };
}

export function useTaskLog(taskId: string): TaskLog {
  const [cursor, setCursor] = useState(0);
  const [held, setHeld] = useState<Held>(EMPTY);
  const [count, setCount] = useState({ total: 0, done: false });
  const task = encodeURIComponent(taskId);
  const page = useResource(
    `/api/task/${task}/events?after=${cursor}&limit=${PAGE}`,
    eventsPageSchema,
    { filter: { taskId } },
  );
  useEffect(() => {
    if (page.kind !== "ready") return;
    const data = page.data;
    setHeld((before) => withNew(before, data.events));
    setCount((before) =>
      before.total === data.total && before.done === data.done
        ? before
        : { total: data.total, done: data.done },
    );
    if (data.next > cursor) setCursor(data.next);
  }, [page, cursor]);
  return {
    events: held.events,
    total: Math.max(count.total, held.events.length),
    done: count.done,
    error: page.kind === "failed" ? page.message : null,
  };
}
