/**
 * What a visit's command did, folded from its events (`course.ts`): its runs, what it waits for, and
 * whether a commit was made in the visit.
 */
import type { VisitEvent } from "../../../numbers/index.js";
import {
  finiteOf,
  flagOf,
  textOf,
  type PayloadFields,
} from "../../../numbers/payload.js";
import type {
  CourseCommandRunView,
  CourseCommandView,
  CourseVisitView,
} from "./course-types.js";
import { setIf } from "./lenient-fields.js";

/** Takes one event of a type into what is known of its visit. */
export type Fold<View> = (
  view: View,
  event: VisitEvent,
  payload: PayloadFields,
) => void;

/** The run a `command.ended` ends: the one it numbers, else the last; made when the log has no start of it. */
function endedRun(
  command: CourseCommandView,
  event: VisitEvent,
  payload: PayloadFields,
): CourseCommandRunView {
  const number = finiteOf(payload["run"]);
  const known =
    number === undefined
      ? command.runs.at(-1)
      : command.runs.findLast((run) => run.run === number);
  if (known !== undefined) return known;
  const made: CourseCommandRunView = {
    run: number ?? command.runs.length + 1,
    startedAt: event.time,
  };
  command.runs.push(made);
  return made;
}

export const COMMAND = new Map<string, Fold<CourseCommandView>>([
  [
    "command.started",
    (command, event, payload) => {
      command.command = textOf(payload["command"]) ?? command.command;
      command.runs.push({
        run: finiteOf(payload["run"]) ?? command.runs.length + 1,
        startedAt: event.time,
      });
      // The next run began: the visit no longer waits for it.
      delete command.wait;
    },
  ],
  [
    "command.ended",
    (command, event, payload) => {
      const run = endedRun(command, event, payload);
      run.endedAt = event.time;
      if (Object.hasOwn(payload, "exitCode"))
        run.exitCode = finiteOf(payload["exitCode"]) ?? null;
      setIf(run, "result", textOf(payload["result"]));
      setIf(run, "timedOut", flagOf(payload["timedOut"]));
      setIf(run, "durationMs", finiteOf(payload["durationMs"]));
      setIf(run, "reason", textOf(payload["reason"]));
      setIf(run, "event", event.id);
      if (run.result !== "retry") delete command.wait;
    },
  ],
  [
    "command.retry_scheduled",
    (command, event, payload) => {
      const wait: NonNullable<CourseCommandView["wait"]> = {
        at: event.time,
        intervalSeconds: finiteOf(payload["intervalSeconds"]) ?? 0,
        dueAt: textOf(payload["dueAt"]) ?? "",
        firstStartedAt: textOf(payload["firstStartedAt"]) ?? "",
      };
      setIf(wait, "maxRuns", finiteOf(payload["maxRuns"]));
      setIf(wait, "timeoutSeconds", finiteOf(payload["timeoutSeconds"]));
      setIf(wait, "note", textOf(payload["note"]));
      command.wait = wait;
    },
  ],
]);

/** Whether the event says that a commit was made in the visit: the runtime's, or the command's own. */
export function madeCommit(
  visit: CourseVisitView,
  event: VisitEvent,
  payload: PayloadFields,
): boolean {
  if (event.type === "workspace.committed") return true;
  const end = textOf(payload["headCommit"]);
  return (
    end !== undefined &&
    visit.startCommit !== undefined &&
    end !== visit.startCommit
  );
}
