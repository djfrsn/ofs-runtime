/**
 * A task's state compared with itself: the rows the runtime reads against the state the task's
 * own events lead to.
 *
 * The store keeps a task's state twice. The `events` table is the log and the truth; `tasks`,
 * `visits`, `stage_outputs` and `gates` are a cache written from each event in the same
 * transaction (`projection.ts`) and read when the runtime continues the task. Anything that can
 * write the state store can change a row without writing an event, and nothing notices. This
 * module rebuilds the task from its events (`rebuildTaskState`) and reports where the two no
 * longer agree. It reads only: nothing here writes. The executor uses `verifyGateAnswer` before
 * it lets a task leave a gate (decision 254).
 *
 * The content of a text or a JSON value is never reported: a difference in one is reported as
 * its two lengths and digests (`difference.ts`), so a gate answer or an agent's output is not
 * printed.
 */
import {
  countText,
  draft,
  indexLog,
  jsonText,
  kept,
  make,
  ref,
  textDifference,
  valueDifference,
  type Difference,
  type LogIndex,
} from "./difference.js";
import { UnknownTaskError } from "./errors.js";
import type { OfsEvent, TaskTrigger } from "./events.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import type { TaskPause } from "./pause-record.js";
import { positionSummary, type Position } from "./position.js";
import { rebuildTaskState, type TaskState } from "./rebuild.js";
import type { TaskResolution } from "./resolution.js";
import type { Store } from "./store.js";
import { compareGates } from "./verify-gates.js";

/** The result of comparing one task's tables with its log. */
export interface TaskVerification {
  taskId: string;
  /** Events of the task the comparison read. */
  events: number;
  /** True when the tables and the log agree everywhere this looks. */
  consistent: boolean;
  differences: Difference[];
}

/** How many missing sequence numbers a difference names. */
const GAPS_SHOWN = 10;

/**
 * Compares the cache tables of `taskId` with the state its events lead to. Reads only.
 * Throws `UnknownTaskError` when the factory's tables hold no row for the task.
 */
export function verifyTaskState(
  store: Store,
  taskId: string,
): TaskVerification {
  const tables = store.taskState(taskId);
  if (!tables) throw new UnknownTaskError(taskId);
  const events = store.events(taskId);
  const index = indexLog(events);
  const differences: Difference[] = [];
  let fromLog: TaskState | undefined;
  try {
    fromLog = rebuildTaskState(events);
  } catch (error) {
    differences.push(unrebuildable(error, events, index));
  }
  if (fromLog !== undefined) {
    differences.push(
      ...compareTask(tables, fromLog, index),
      ...compareStages(tables, fromLog, index),
      ...compareGates(tables, fromLog, index),
    );
  }
  differences.push(...compareNumbering(store, events));
  return {
    taskId,
    events: events.length,
    consistent: differences.length === 0,
    differences,
  };
}

/**
 * The differences that stop a task from leaving gate `gateId` on its row (decision 254):
 * those of the gate itself (its row against its `gate.opened` and `gate.answered` events), and a
 * log that does not rebuild. The same comparison as `verifyTaskState`, narrowed to what the
 * gate's answer rests on. A position or a status written into the task's row is not looked at
 * here (`ofs verify` reports it). Reads only.
 */
export function verifyGateAnswer(
  store: Store,
  taskId: string,
  gateId: string,
): Difference[] {
  return verifyTaskState(store, taskId).differences.filter(
    (d) => d.gateId === gateId || d.kind === "log-unrebuildable",
  );
}

// ---------------------------------------------------------------------------
// The task row
// ---------------------------------------------------------------------------

/** A terminal status in the table that no event of that name backs. */
function statusNote(status: string, index: LogIndex): string | undefined {
  if (status === "completed" && index.completed === undefined)
    return "the log holds no task.completed event";
  if (status === "failed" && index.failed === undefined)
    return "the log holds no task.failed event";
  if (status === "cancelled" && index.cancelled === undefined)
    return "the log holds no task.cancelled event";
  return undefined;
}

function comparePosition(
  table: Position,
  log: Position,
  index: LogIndex,
): Difference | undefined {
  return textDifference(
    draft(
      "task-position",
      "position",
      index.lastStep,
      `the table is at ${positionSummary(table)}, the log at ${positionSummary(log)}; the position is compared as the JSON the step stored`,
    ),
    JSON.stringify(table),
    JSON.stringify(log),
  );
}

/** A due time as the report shows it: the ISO time the log holds, or nothing. */
function dueText(at: number | undefined): string | undefined {
  return at === undefined ? undefined : new Date(at).toISOString();
}

function compareTask(
  table: TaskState,
  log: TaskState,
  index: LogIndex,
): Difference[] {
  return [
    textDifference(
      draft("task-request", "request", index.created),
      table.request,
      log.request,
    ),
    valueDifference(
      draft("task-ticket", "ticket", index.created),
      table.ticket,
      log.ticket,
    ),
    textDifference(
      draft("task-name", "name", index.named),
      nameText(table),
      nameText(log),
    ),
    textDifference(
      draft("task-trigger", "the automation that started it", index.created),
      objectText(table.trigger),
      objectText(log.trigger),
    ),
    textDifference(
      draft("task-source", "the source of its factory", index.created),
      objectText(table.factorySource),
      objectText(log.factorySource),
    ),
    valueDifference(
      draft("task-entry-stage", "entry stage", index.created),
      table.entryStage,
      log.entryStage,
    ),
    valueDifference(
      draft(
        "task-status",
        "status",
        index.lastStep,
        statusNote(table.status, index),
      ),
      table.status,
      log.status,
    ),
    textDifference(
      draft(
        "task-failure-reason",
        "failure reason",
        index.failed ?? index.lastStep,
      ),
      table.failureReason,
      log.failureReason,
    ),
    textDifference(
      draft("task-result", "result", index.completed ?? index.lastStep),
      jsonText(table.result),
      jsonText(log.result),
    ),
    valueDifference(
      draft(
        "task-retry-due",
        "the time the next run of a waiting command stage is due",
        index.retryDue,
        "the runtime waits for the recorded time, so a row that says another time would move the next run",
      ),
      dueText(table.retryDueAt),
      dueText(log.retryDueAt),
    ),
    textDifference(
      draft(
        "task-resolved",
        "the resolution a person recorded for the task",
        index.resolved,
        "a resolution says a person finished this task's work by hand (docs/cli.md); it is the last task.resolved of the log, and a task.retried or a task.reopened after it ends it",
      ),
      objectText(table.resolved),
      objectText(log.resolved),
    ),
    textDifference(
      draft(
        "task-paused",
        "the pause a person gave the task",
        index.paused,
        "no runner starts a paused task; the pause is the last task.paused of the log, and a task.resumed or an end after it ends it",
      ),
      objectText(table.paused),
      objectText(log.paused),
    ),
    comparePosition(table.position, log.position, index),
  ].filter(kept);
}

/** A part of the row that is kept as JSON, as the comparison reads it: its text, or nothing. */
const objectText = (
  value:
    | TaskResolution
    | TaskPause
    | TaskTrigger
    | FactorySourceRecord
    | undefined,
): string | undefined =>
  value === undefined ? undefined : JSON.stringify(value);

/** The name as the comparison reads it: with whether it stands in for a title. */
const nameText = ({ name, standIn }: TaskState): string | undefined =>
  standIn === true ? `${name ?? ""} (from the request)` : name;

// ---------------------------------------------------------------------------
// Visits and accepted outputs
// ---------------------------------------------------------------------------

const union = (a: readonly string[], b: readonly string[]): string[] => [
  ...new Set([...a, ...b]),
];

function compareStages(
  table: TaskState,
  log: TaskState,
  index: LogIndex,
): Difference[] {
  const out: Array<Difference | undefined> = [];
  for (const stage of union(
    Object.keys(table.visits),
    Object.keys(log.visits),
  )) {
    out.push(
      valueDifference(
        draft(
          "stage-visits",
          `visits of stage ${stage}`,
          index.visit.get(stage),
        ),
        countText(table.visits[stage]),
        countText(log.visits[stage]),
      ),
    );
  }
  for (const stage of union(
    Object.keys(table.outputs),
    Object.keys(log.outputs),
  )) {
    const event = index.output.get(stage);
    out.push(
      valueDifference(
        draft(
          "stage-outputs",
          `visit of the accepted outputs of stage ${stage}`,
          event,
        ),
        countText(table.outputs[stage]?.visit),
        countText(log.outputs[stage]?.visit),
      ),
      textDifference(
        draft("stage-outputs", `accepted outputs of stage ${stage}`, event),
        jsonText(table.outputs[stage]?.outputs),
        jsonText(log.outputs[stage]?.outputs),
      ),
    );
  }
  return out.filter(kept);
}

// ---------------------------------------------------------------------------
// The log's own numbering
// ---------------------------------------------------------------------------

/**
 * Sequence numbers missing between the task's first and last event. The log is append-only in
 * the store (a trigger refuses an update or a delete), so a gap means a row was removed by
 * something that bypassed it. What this can show is bounded: the numbering is per factory, so a
 * missing number may be a row of another task of the same factory, and a row deleted after the
 * task's last event leaves no gap at all.
 */
function compareNumbering(
  store: Store,
  events: readonly OfsEvent[],
): Difference[] {
  const first = events[0];
  const last = events.at(-1);
  if (first === undefined || last === undefined) return [];
  const missing = store.missingSeq(first.seq, last.seq);
  if (missing.length === 0) return [];
  const named = missing.slice(0, GAPS_SHOWN).join(", ");
  const gap = missing[0] ?? 0;
  // The gap lies before the task's last event, so there is always an event after it.
  const next = events.find((event) => event.seq > gap) ?? last;
  return [
    make(
      draft(
        "log-gap",
        "the log",
        ref(next),
        "a row was deleted from the append-only log; the store numbers events per factory, so a missing number may be a row of another task of this factory, and a row deleted after this task's last event leaves no gap to find",
      ),
      {
        table: `no event row with seq ${named}${missing.length > GAPS_SHOWN ? ` and ${missing.length - GAPS_SHOWN} more` : ""} (${missing.length} in all)`,
        log: `this task's events run from seq ${first.seq} (${first.type}) to seq ${last.seq} (${last.type})`,
      },
    ),
  ];
}

/** The log does not rebuild into a state at all: the comparison cannot be made. */
function unrebuildable(
  error: unknown,
  events: readonly OfsEvent[],
  index: LogIndex,
): Difference {
  const first = events[0];
  return make(
    draft(
      "log-unrebuildable",
      "the log",
      first === undefined ? index.lastStep : ref(first),
      "the tables cannot be compared with the log until this is explained; only the log's own numbering was checked",
    ),
    {
      table: "rows for this task",
      log: `${events.length} events that do not rebuild into a state: ${error instanceof Error ? error.message : String(error)}`,
    },
  );
}
