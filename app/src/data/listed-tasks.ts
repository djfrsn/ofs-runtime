/**
 * What the lists of tasks that were read say a task is called. The page of a task is opened from one
 * of them: until its own record is here it goes by what they call it, and not by its id.
 */
import type { QueryClient } from "@tanstack/react-query";
import { z } from "zod";

/** The first name of the key of each read that lists tasks. */
const LISTS: ReadonlySet<unknown> = new Set([
  "overview",
  "frame",
  "tasks",
  "inbox",
  "workers",
  "blueprint",
  "automations",
  "measure",
]);

const word = z.string().trim().min(1).optional().catch(undefined);

/** A task in any of them: a gate, a poll and a verdict have the task's id beside their own. */
const Entry = z.object({
  id: word,
  taskId: word,
  name: word,
  ticket: word,
  title: word,
  taskTitle: word,
});
type EntryData = z.infer<typeof Entry>;

/** Every entry of the task in an answer, however deep it stands. */
function entriesIn(answer: unknown, task: string): EntryData[] {
  if (!(answer instanceof Object)) return [];
  const inner: unknown[] = Object.values(answer);
  const found = inner
    .filter((one) => one instanceof Object)
    .flatMap((one) => entriesIn(one, task));
  // Looked at before it is read as an entry: a list of tasks has many that are not this one.
  if (!inner.includes(task)) return found;
  const entry = Entry.safeParse(answer).data;
  const isIt = entry?.taskId === task || entry?.id === task;
  return entry !== undefined && isIt ? [entry, ...found] : found;
}

/**
 * Its name if any list has one, else the key people report it by, else the first line of its request:
 * a list may have only that line of a task that has a name. Of two names, two keys or two lines, the
 * one that was read last. Undefined for a task that no list has.
 */
export function listedName(
  client: QueryClient,
  task: string,
): string | undefined {
  const entries = client
    .getQueryCache()
    .getAll()
    .filter(({ queryKey }) => LISTS.has(queryKey[0]))
    .toSorted((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .flatMap(({ state }) => entriesIn(state.data, task));
  return (
    entries.find(({ name }) => name !== undefined)?.name ??
    entries.find(({ ticket }) => ticket !== undefined)?.ticket ??
    entries
      .map(({ title, taskTitle }) => title ?? taskTitle)
      .find((title) => title !== undefined)
  );
}
