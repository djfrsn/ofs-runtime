/**
 * What a person tries before they say that a change works (docs/execution.md, "Marks"): in a factory
 * whose states name a mark a person gives, the worker that made the change says in one line, beside
 * its outputs, what to open or do. Nothing here can refuse a result.
 */
import type { Json, JsonObject } from "../model/types.js";
import { textOf } from "../numbers/payload.js";
import type { StageSettings } from "./config.js";
import { newEvent, type EventContext, type NewEvent } from "./events.js";
import { statesOf } from "./state-definitions.js";
import type { Store } from "./store.js";

/** The longest line that is kept, in characters: about two lines of a phone. */
const LINE_LIMIT = 120;

const ASK =
  'When this is released a person tries it. Beside `outputs`, the block of a `done` result says in one short line what to open or do to see that the change works: `"try": "<one action, as a person does it>"`. Name what they see, not files, tests or commands of this repository. Leave it out when there is nothing to see.';

/** `text` as one line without control characters, cut to its limit; undefined when it says nothing. */
export function oneLine(text: string | undefined): string | undefined {
  const line = text?.replace(/[\s\p{Cc}]+/gu, " ").trim();
  if (line === undefined || line === "") return undefined;
  return line.length > LINE_LIMIT
    ? `${line.slice(0, LINE_LIMIT - 1).trimEnd()}…`
    : line;
}

/** The `try` of a result; what is no text is left out. */
export const readTry = (value: Json | undefined): string | undefined =>
  oneLine(textOf(value));

/** Whether this stage is asked: it changes files, in a factory with a mark a person gives. */
const asked = (ext: JsonObject, stage: StageSettings): boolean =>
  stage.review === undefined &&
  stage.deliver === undefined &&
  stage.readOnly !== true &&
  statesOf(ext).some(({ personMarks = [] }) => personMarks.length > 0);

/** What a stage that is asked is told after its result protocol; "" for any other. */
export const tryPrompt = (ext: JsonObject, stage: StageSettings): string =>
  asked(ext, stage) ? `\n\n${ASK}` : "";

/** The line a task says to try: the newest of its log. */
export const suggestedTry = (
  store: Store,
  taskId: string,
): string | undefined =>
  store.eventsOf(taskId, ["mark.try_suggested"]).at(-1)?.payload.text;

/** The event of a result's line; none for a stage that is not asked, or for the line there is. */
export function tryEvents(
  store: Store,
  ext: JsonObject,
  stage: StageSettings,
  given: {
    taskId: string;
    visit: number;
    text: string | undefined;
    ctx: EventContext;
  },
): NewEvent[] {
  const { taskId, visit, text, ctx } = given;
  if (text === undefined || !asked(ext, stage)) return [];
  if (suggestedTry(store, taskId) === text) return [];
  return [newEvent("mark.try_suggested", { visit, text }, ctx)];
}
