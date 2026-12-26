/** How the page of a visit reads the texts of one event, and what its address says at first. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import { rawEventPath, textPath } from "./depth-reads.ts";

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
  /** There is no text to show, and there will be none. */
  readonly missing?: true;
}

const NOT_KEPT = "is not kept by this server";

const shown = (
  read: {
    readonly data: Text | null | undefined;
    readonly isError: boolean;
  },
  what: string,
  missing = NOT_KEPT,
): Shown => {
  if (read.isError)
    return {
      text: undefined,
      note: `${what} could not be read.`,
      missing: true,
    };
  if (read.data === undefined) return { text: undefined, note: "Loading…" };
  if (read.data === null)
    return { text: undefined, note: `${what} ${missing}.`, missing: true };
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
  /** What the text is called, and what is said of one that is not there. */
  words: { readonly what: string; readonly missing?: string } = {
    what: "The text",
  },
): Shown {
  const { ask } = useServices();
  const read = useQuery({
    queryKey: ["task-text", task, event, path],
    queryFn: () => readText(ask, textPath(task, event, path)),
    enabled: on,
    retry: false,
  });
  return shown(read, words.what, words.missing);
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
 * kind the activity is narrowed to (`kind=<kind>`),
 * and whether it lists all the task's events (`events=all`). Nothing writes them back: they make a
 * state of the page something an address can name.
 */
export function useSaid(word: "kind" | "events"): string | null {
  const { addresses } = useServices();
  const [said] = useState(() =>
    new URL(
      addresses.current(),
      "http://control-room.invalid",
    ).searchParams.get(word),
  );
  return said;
}
