/**
 * What the row of one event says, for every kind of event this page knows (docs/events.md). An
 * event of any other kind has no words here: its row shows its type and what it carries, as text
 * (`unknownText`), and is never left out.
 */
import type { ListedEventData } from "./depth-reads.ts";
import { type EventRow, type Say, obj } from "./event-parts.ts";
import { SAYS_BENCH } from "./event-words-bench.ts";
import { SAYS_DOCUMENT } from "./event-words-document.ts";
import { SAYS_FLOW } from "./event-words-flow.ts";
import { SAYS_QUEUE } from "./event-words-queue.ts";
import { SAYS_SCORE } from "./event-words-score.ts";
import { SAYS_WORK } from "./event-words-work.ts";

export type { EventRow, EventText } from "./event-parts.ts";
export { sizeText, usageText } from "./event-parts.ts";

const SAYS: ReadonlyMap<string, Say> = new Map(
  Object.entries({
    ...SAYS_FLOW,
    ...SAYS_QUEUE,
    ...SAYS_SCORE,
    ...SAYS_WORK,
    ...SAYS_DOCUMENT,
    ...SAYS_BENCH,
  }),
);

/** The kinds of event the page has words for. */
export const KNOWN_TYPES: readonly string[] = [...SAYS.keys()];

/** The row of an event, or nothing for an event of a kind the page does not know. */
export function rowOf(event: ListedEventData): EventRow | undefined {
  try {
    return SAYS.get(event.type)?.(obj(event.payload), event);
  } catch {
    // What it carries is not what its kind should: shown as sent, like a kind that is not known.
    return undefined;
  }
}

/** An event of a kind the page does not know, as it was sent: text, for a block of text. */
export function unknownText(event: ListedEventData): string {
  const { id: _id, seq: _seq, time: _time, kind: _kind, ...sent } = event;
  return JSON.stringify(sent, null, 1);
}

/** `10:49:30`, where the reader is; a text that is no time, as it was given. */
export function clockText(at: string | undefined): string {
  if (at === undefined) return "";
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  return [time.getHours(), time.getMinutes(), time.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
