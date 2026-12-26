/** The states of a task and its marks in words, for `ofs show`, `ofs tasks`, `ofs mark` and the text log. */
import type { OfsEvent, PayloadMap } from "./events.js";
import { quote } from "./finally-log.js";
import type { StatePart, StateView, TaskStates } from "./states-types.js";
import { nextState } from "./task-states.js";

type Said = Pick<
  PayloadMap["mark.given"],
  "mark" | "result" | "commit" | "link" | "reason"
>;

/** What was said with a mark: ` for commit 0123456789ab: "reason" (link)`. */
function withMark({ commit, link, reason }: Partial<Said>): string {
  const at = commit === undefined ? "" : ` for commit ${commit.slice(0, 12)}`;
  const why = reason === undefined ? "" : `: ${quote(reason)}`;
  return `${at}${why}${link === undefined ? "" : ` (${link})`}`;
}

/** `main-checks is red for commit 0123456789ab: "two tests fail" (https://…)`. */
export const markText = (said: Said): string =>
  `${said.mark} is ${said.result}${withMark(said)}`;

/** A part that runs, waits or failed. */
const partText = (part: StatePart): string =>
  part.kind === "mark"
    ? `${part.name} is red${withMark(part)}`
    : `${part.name} ${part.is === "failed" ? "failed" : `is ${part.is}`}`;

const countText = ({ green, of }: StateView): string => `${green} of ${of}`;

function stateLine(state: StateView): string {
  if (state.of === 0) return `    ${state.name}: not needed\n`;
  const busy = state.parts
    .filter(({ is }) => is === "running" || is === "waiting" || is === "failed")
    .map((part) => `; ${partText(part)}`);
  const skipped = state.parts
    .filter(({ is }) => is === "not-needed")
    .map(({ name }) => `; ${name} is not needed`);
  return `    ${state.name}: ${state.reached ? "reached, " : ""}${countText(state)} green${[...busy, ...skipped].join("")}\n`;
}

/** The lines of `ofs show`; nothing for a task of a factory without states. */
export function statesText(task: TaskStates | undefined): string {
  if (task === undefined) return "";
  const { states, reached, marks = [] } = task;
  const others = marks.map((mark) => `    mark ${markText(mark)}\n`).join("");
  if (states.length === 0)
    return `  states: none recorded, the factory named none when this task was created; ${others === "" ? "no marks\n" : `its marks:\n${others}`}`;
  const now = reached === undefined ? "none reached" : `${reached} reached`;
  return `  states: ${now}\n${states.map(stateLine).join("")}${others}`;
}

/** How far a task in a list is: `Tested; Merged 0 of 1 green`. */
export function statesLine(task: TaskStates | undefined): string | undefined {
  if (task === undefined || task.states.length === 0) return undefined;
  const next = nextState(task);
  const failed = next?.parts.find(({ is }) => is === "failed");
  return [
    task.reached ?? "none reached",
    ...(next === undefined ? [] : [`${next.name} ${countText(next)} green`]),
    ...(failed === undefined
      ? []
      : [`${failed.name} ${failed.kind === "mark" ? "is red" : "failed"}`]),
  ].join("; ");
}

export function describeMarkEvent(e: OfsEvent): string | undefined {
  if (e.type === "mark.try_suggested")
    return `to try: ${quote(e.payload.text)}`;
  if (e.type !== "mark.given") return undefined;
  const { by, delegate } = e.payload;
  return `mark ${markText(e.payload)}, given by ${delegate === undefined ? by : `${delegate} (${by})`}`;
}
