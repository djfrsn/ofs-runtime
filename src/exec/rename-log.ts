/** The text log's line for a new name of the task. Part of `log.ts`, kept apart so that file stays small. */
import { doneByText } from "./answerer.js";
import type { OfsEvent } from "./events.js";

export function describeRenameEvent(e: OfsEvent): string | undefined {
  if (e.type !== "task.renamed") return undefined;
  const { name, channel } = e.payload;
  const what =
    name === undefined ? "name taken away" : `renamed ${JSON.stringify(name)}`;
  return `task ${what} by ${doneByText(e.payload)} via ${channel}`;
}
