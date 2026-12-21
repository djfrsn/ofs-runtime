/**
 * One task (`#/task/<id>`, `#/task/<id>/e-<event-id>`): the header, what it waits on (an open
 * gate with its commands, or a failure with its retry command), the stage visits, and the
 * timeline of its log, read page by page and drawn a chunk at a time. Follows the event feed: a
 * new event adds to what is shown without moving the reader or closing what they opened.
 */
import { useMemo, useState } from "react";
import type {
  GateView,
  TaskResponse,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { useResource } from "../../data/services.tsx";
import { ErrorBox } from "../../kit/alert.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import type { Route } from "../../shell/routes.ts";
import { useDocumentTitle } from "../../shell/title.tsx";
import { GATE_REFRESH, GateCard } from "../shared/gate-card.tsx";
import { Documents } from "./documents.tsx";
import type { BodyContext } from "./event-parts.tsx";
import { sheetState } from "./evidence.tsx";
import { RunningTurn } from "./running-turn.tsx";
import { taskResponseSchema } from "./schema.ts";
import { StageSummary } from "./stage-summary.tsx";
import { TaskHeader } from "./task-header.tsx";
import { Timeline } from "./timeline.tsx";
import { type TaskLog, useTaskLog } from "./use-task-log.ts";

type Gates = ReadonlyMap<string, readonly string[]>;

function gatesKey(gates: readonly GateView[]): string {
  return JSON.stringify(gates.map((gate) => [gate.id, gate.answerCommands]));
}

/**
 * The open gates' commands by gate id, the same object for as long as they do not change, so a
 * reload that changes nothing about the gates redraws no event.
 */
function useOpenGates(gates: readonly GateView[]): Gates {
  const key = gatesKey(gates);
  const [held, setHeld] = useState<{ key: string; map: Gates }>(() => ({
    key,
    map: new Map(gates.map((gate) => [gate.id, gate.answerCommands])),
  }));
  if (held.key === key) return held.map;
  const next = {
    key,
    map: new Map(gates.map((gate) => [gate.id, gate.answerCommands])),
  };
  setHeld(next);
  return next.map;
}

function LogStatus(props: {
  readonly log: TaskLog;
  readonly target: string | null;
}) {
  const { log, target } = props;
  const missing =
    target !== null &&
    log.done &&
    !log.events.some((event) => `e-${event.id}` === target);
  const status =
    log.error === null
      ? log.done
        ? ""
        : `Loaded ${log.events.length} of ${plural(log.total, "event")}…`
      : `Could not load the log: ${log.error}`;
  return (
    <>
      <p role="status" className="m-0 mt-sm text-sm text-muted">
        {status}
      </p>
      {missing ? (
        <p data-slot="note" className="m-0 mt-sm text-ink-2">
          The address names the event {target.slice(2)}, which is not in this
          task’s log.
        </p>
      ) : null}
    </>
  );
}

function TaskLoaded(props: {
  readonly data: TaskResponse;
  readonly target: string | null;
}) {
  const { task, now } = props.data;
  const log = useTaskLog(task.id);
  const openGates = useOpenGates(task.openGates);
  const context = useMemo<BodyContext>(
    () => ({ taskId: task.id, openGates }),
    [task.id, openGates],
  );
  const sheet = useMemo(
    () => (log.done ? sheetState(log.events) : null),
    [log.done, log.events],
  );
  return (
    <>
      <TaskHeader task={task} now={now} sheet={sheet} />
      {task.openGates.length > 0 ? (
        <div data-slot="gate-list" className="grid gap-sm">
          {task.openGates.map((gate) => (
            <GateCard key={gate.id} gate={gate} now={now} />
          ))}
        </div>
      ) : null}
      <Documents taskId={task.id} documents={task.documents} />
      <StageSummary taskId={task.id} visits={task.stageVisits} />
      <Timeline events={log.events} context={context} target={props.target} />
      <LogStatus log={log} target={props.target} />
      {task.turnInProgress === undefined ? null : (
        <RunningTurn turn={task.turnInProgress} now={now} />
      )}
    </>
  );
}

function TaskPage(props: {
  readonly taskId: string;
  readonly target: string | null;
}) {
  useDocumentTitle(props.taskId);
  const task = useResource(
    `/api/task/${encodeURIComponent(props.taskId)}`,
    taskResponseSchema,
    // Its own events, and the minute's re-read a gate's note needs (`GATE_REFRESH`).
    { filter: { taskId: props.taskId }, ...GATE_REFRESH },
  );
  switch (task.kind) {
    case "loading":
      return (
        <>
          <ViewTitle verbatim>{props.taskId}</ViewTitle>
          <p role="status" className="text-muted">
            Loading the task…
          </p>
        </>
      );
    case "failed":
      return (
        <>
          <p className="m-0 mb-2xs text-sm text-muted">
            <a href="#/tasks">Tasks</a>
          </p>
          <ViewTitle verbatim>{props.taskId}</ViewTitle>
          <ErrorBox
            title="This task could not be shown"
            message={task.message}
          />
        </>
      );
    case "ready":
      return <TaskLoaded data={task.data} target={props.target} />;
  }
}

export function TaskView(props: { readonly route: Route }) {
  const taskId = props.route.id ?? "";
  return <TaskPage key={taskId} taskId={taskId} target={props.route.eventId} />;
}
