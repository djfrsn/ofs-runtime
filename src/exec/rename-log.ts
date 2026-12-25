/** What the text log says of a task's name. Part of `log.ts`, kept apart so that file stays small. */
import { doneByText } from "./answerer.js";
import type { OfsEvent, PayloadMap } from "./events.js";

const NAME_FROM = { given: "given", derived: "derived from the request" };

/** The name on the line of a created task, and where it came from; empty when neither is recorded. */
export const startNameText = ({
  name,
  nameFrom,
}: PayloadMap["task.created"]): string =>
  name === undefined || nameFrom === undefined
    ? ""
    : ` (name ${JSON.stringify(name)}, ${NAME_FROM[nameFrom]})`;

export function describeRenameEvent(e: OfsEvent): string | undefined {
  if (e.type === "title.failed")
    return `no title written, the name stays: ${e.payload.reason}`;
  if (e.type !== "task.renamed") return undefined;
  const { name, channel, writtenBy } = e.payload;
  if (writtenBy !== undefined)
    return `task titled ${JSON.stringify(name)} by a model (${writtenBy.adapter}/${writtenBy.model})`;
  const what =
    name === undefined ? "name taken away" : `renamed ${JSON.stringify(name)}`;
  return `task ${what} by ${doneByText(e.payload)} via ${channel}`;
}
