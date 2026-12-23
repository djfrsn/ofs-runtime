/**
 * How the page of a visit reads its events and the texts of one event. The events come by pages:
 * the first when the list is drawn, the next when a person asks for more or the log has grown, so
 * a long activity costs what is on the screen. A page that was read is not read again: an event
 * never changes, and a new one is added after the last.
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import {
  type EventKind,
  type EventsPageData,
  type ListedEventData,
  rawEventPath,
  readTaskEvents,
  readVisitEvents,
  textPath,
} from "./depth-reads.ts";

/** Whose events are listed: those of one visit, or all of the task. */
export type Scope =
  | { readonly kind: "visit"; readonly n: number }
  | { readonly kind: "task" };

type Page = EventsPageData & { readonly missing?: boolean };

export interface Events {
  readonly events: readonly ListedEventData[];
  /** Nothing was read yet. */
  readonly waiting: boolean;
  /** The server has no such list. */
  readonly missing: boolean;
  readonly failed: boolean;
  /** Every event there is now was read. */
  readonly done: boolean;
  /** The last event that was looked at, of whatever kind. */
  readonly reached: number;
  readonly loading: boolean;
  readonly more: () => void;
}

/**
 * The events of `scope` of the kinds asked for, as far as they were read. `version` is anything
 * that changes when the task's log grows: the list then asks for what came after its last event.
 * `reach` is the place in the log of an event the list must hold: pages are asked for up to it.
 */
export function useEvents(
  task: string,
  scope: Scope,
  kinds: readonly EventKind[],
  version: unknown,
  reach?: number,
): Events {
  const { ask } = useServices();
  const of = scope.kind === "visit" ? scope.n : "all";
  const read = useInfiniteQuery({
    queryKey: ["task-events", task, of, kinds.join(",")],
    queryFn: async ({ pageParam }): Promise<Page> => {
      const page =
        scope.kind === "visit"
          ? await readVisitEvents(ask, task, scope.n, pageParam, kinds)
          : await readTaskEvents(ask, task, pageParam);
      return page ?? { events: [], next: pageParam, done: true, missing: true };
    },
    initialPageParam: 0,
    // There is always a place to ask on from: the log may have grown.
    getNextPageParam: (last) => last.next,
    retry: false,
  });
  const pages = read.data?.pages ?? [];
  const last = pages.at(-1);
  const done = last?.done === true;
  const reached = last?.next ?? 0;
  const idle = !read.isFetching && last !== undefined;
  const { fetchNextPage } = read;
  // What the log gained since the last page was read. The first version that is known of a list
  // is the one its pages were read at: another list (the other scope, another kind) begins anew.
  const list = `${of}/${kinds.join(",")}`;
  const seen = useRef({ list, version });
  useEffect(() => {
    if (!idle) return;
    const was = seen.current;
    if (was.list === list && was.version === version) return;
    seen.current = { list, version };
    if (was.list === list && was.version !== undefined && done)
      void fetchNextPage();
  }, [list, version, idle, done, fetchNextPage]);
  useEffect(() => {
    if (idle && !done && reach !== undefined && reached < reach)
      void fetchNextPage();
  }, [idle, done, reach, reached, fetchNextPage]);
  return {
    events: pages.flatMap((page) => page.events),
    waiting: last === undefined && !read.isError,
    // A list the server does not have is known by its first page; a later one that is not
    // answered leaves what was read.
    missing: pages[0]?.missing === true,
    failed: read.isError,
    done,
    reached,
    loading: read.isFetching,
    more: () => {
      if (idle) void fetchNextPage();
    },
  };
}

/** A text as the server sent it, and whether it sent all of it. */
interface Text {
  readonly text: string;
  readonly whole: boolean;
}

async function readText(ask: Ask, path: string): Promise<Text | null> {
  const reply = await ask(path);
  if (reply.status === 404 || reply.status === 400) return null;
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return {
    text: await reply.text(),
    whole: reply.headers.get("X-Next-Offset") === null,
  };
}

/** What a block of text shows: the text, or what is said in its place. */
export interface Shown {
  readonly text: string | undefined;
  readonly note: string | undefined;
}

const shown = (
  read: {
    readonly data: Text | null | undefined;
    readonly isError: boolean;
  },
  what: string,
): Shown => {
  if (read.isError)
    return { text: undefined, note: `${what} could not be read.` };
  if (read.data === undefined) return { text: undefined, note: "Loading…" };
  if (read.data === null)
    return { text: undefined, note: `${what} is not kept by this server.` };
  return {
    text: read.data.text,
    note: read.data.whole
      ? undefined
      : "This is the beginning. The whole text is in the task's log.",
  };
};

/** One text of an event (`payload.output`, `payload.prompt`, `payload.reply`), asked for when `on`. */
export function useEventText(
  task: string,
  event: string,
  path: string,
  on: boolean,
): Shown {
  const { ask } = useServices();
  const read = useQuery({
    queryKey: ["task-text", task, event, path],
    queryFn: () => readText(ask, textPath(task, event, path)),
    enabled: on,
    retry: false,
  });
  return shown(read, "The text");
}

/** The event as it is stored, as text set out for reading, asked for when `on`. */
export function useRawEvent(task: string, event: string, on: boolean): Shown {
  const { ask } = useServices();
  const read = useQuery({
    queryKey: ["task-event-raw", task, event],
    queryFn: async (): Promise<Text | null> => {
      const raw = await readText(ask, rawEventPath(task, event));
      if (raw === null) return null;
      try {
        return { ...raw, text: JSON.stringify(JSON.parse(raw.text), null, 2) };
      } catch {
        return raw;
      }
    },
    enabled: on,
    retry: false,
  });
  return shown(read, "The stored event");
}

/** Whether the task has that event at all, for a server that cannot say which visit it is of. */
export const eventThereQuery = (ask: Ask, task: string, event: string) => ({
  queryKey: ["task-event-there", task, event],
  queryFn: async () => (await ask(rawEventPath(task, event))).ok,
  retry: false,
});

/**
 * What the address says beyond the place of the page, read once when a part is first drawn: the
 * stage that is open in place (`open=<n>`), the kind the activity is narrowed to (`kind=<kind>`),
 * and whether it lists all the task's events (`events=all`). Nothing writes them back: they make a
 * state of the page something an address can name.
 */
export function useSaid(word: "open" | "kind" | "events"): string | null {
  const { addresses } = useServices();
  const [said] = useState(() =>
    new URL(
      addresses.current(),
      "http://control-room.invalid",
    ).searchParams.get(word),
  );
  return said;
}
