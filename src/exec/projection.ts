import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { EventOf, OfsEvent, TaskTrigger } from "./events.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import { projectPause } from "./pause-record.js";
import { resolutionOf } from "./resolution.js";
import { withoutOutputs } from "./rounds.js";

/**
 * The cache tables of the state store, updated from one event at a time inside the store's
 * `append` transaction. The log is the truth; these tables are what reads use.
 */

/** Updates the cache tables from one event (called inside `append`'s transaction). */
export function projectEvent(
  db: DatabaseSync,
  event: OfsEvent,
  at: number,
): void {
  projectPause(db, event);
  switch (event.type) {
    case "task.created":
      insertTask(db, event, at);
      break;
    case "step.committed":
      setTask(
        db,
        event.taskId,
        {
          status: event.payload.status,
          position: JSON.stringify(event.payload.position),
        },
        at,
      );
      break;
    case "task.renamed":
      // Nothing of the task's work changed, so `updated_at` stays.
      db.prepare("UPDATE tasks SET name = ?, stand_in = NULL WHERE id = ?").run(
        event.payload.name ?? null,
        event.taskId,
      );
      break;
    // A task that reached an end waits for nothing: `retry_due_at` goes with the end. Its steps
    // may be owed from here on, until a runner finds that none is (`Store.settleEnds`).
    case "task.failed":
      setTask(
        db,
        event.taskId,
        { failure_reason: event.payload.reason, retry_due_at: null },
        at,
      );
      checkEnd(db, event);
      break;
    case "task.completed":
      setTask(
        db,
        event.taskId,
        { result: JSON.stringify(event.payload.result), retry_due_at: null },
        at,
      );
      checkEnd(db, event);
      break;
    case "task.cancelled":
      setTask(
        db,
        event.taskId,
        {
          status: "cancelled",
          failure_reason: event.payload.reason,
          retry_due_at: null,
        },
        at,
      );
      checkEnd(db, event);
      break;
    // Written after the end, so a runner may have looked at that already.
    case "finally.owed":
      checkEnd(db, event);
      break;
    // A retry gives the task a step to run again, so the end a person resolved is no longer its
    // end and the resolution goes with it (`resolution.ts`, 335). So does opening it again.
    case "task.retried":
      leaveEnd(db, event, at);
      break;
    case "task.reopened":
      leaveEnd(db, event, at, { result: null });
      for (const stage of withoutOutputs(event.payload))
        db.prepare(
          "DELETE FROM stage_outputs WHERE task_id = ? AND stage = ?",
        ).run(event.taskId, stage);
      break;
    // A person finished the task by hand: the record only, nothing else of the task changes.
    case "task.resolved":
      setTask(
        db,
        event.taskId,
        { resolved: JSON.stringify(resolutionOf(event)) },
        at,
      );
      break;
    // The due time of a waiting command stage (`x-ofs.run.retry`): set when a run is scheduled,
    // cleared when one starts, so the row says what the log says (`ofs verify`).
    case "command.retry_scheduled":
      setTask(
        db,
        event.taskId,
        { retry_due_at: Date.parse(event.payload.dueAt) },
        at,
      );
      break;
    case "command.started":
      setTask(db, event.taskId, { retry_due_at: null }, at);
      break;
    default:
      projectStageEvent(db, event, at);
  }
}

/** The task goes on from the position the event gives it, and is at no end any more. */
function leaveEnd(
  db: DatabaseSync,
  { taskId, payload }: EventOf<"task.retried" | "task.reopened">,
  at: number,
  also: Record<string, SQLInputValue> = {},
): void {
  setTask(
    db,
    taskId,
    {
      status: "queued",
      failure_reason: null,
      retry_due_at: null,
      resolved: null,
      position: JSON.stringify(payload.position),
      ...also,
    },
    at,
  );
  db.prepare("DELETE FROM ends_to_check WHERE task_id = ?").run(taskId);
}

/** The visit counts, outputs and gates of a stage. */
function projectStageEvent(
  db: DatabaseSync,
  event: OfsEvent,
  at: number,
): void {
  switch (event.type) {
    case "visit.counted":
      db.prepare(
        `INSERT INTO visits (task_id, stage, count) VALUES (?, ?, ?)
             ON CONFLICT (task_id, stage) DO UPDATE SET count = excluded.count`,
      ).run(event.taskId, event.stage ?? "", event.payload.visit);
      break;
    case "output.accepted":
      db.prepare(
        `INSERT INTO stage_outputs (task_id, stage, visit, outputs) VALUES (?, ?, ?, ?)
             ON CONFLICT (task_id, stage) DO UPDATE SET visit = excluded.visit, outputs = excluded.outputs`,
      ).run(
        event.taskId,
        event.stage ?? "",
        event.payload.visit,
        JSON.stringify(event.payload.outputs),
      );
      break;
    case "gate.opened":
      insertGate(db, event, at);
      break;
    case "gate.answered":
      answerGateRow(db, event, at);
      break;
    case "gate.reopened":
      reopenGateRow(db, event);
      break;
    default:
      break;
  }
}

function insertGate(
  db: DatabaseSync,
  event: EventOf<"gate.opened">,
  at: number,
): void {
  const p = event.payload;
  db.prepare(
    `INSERT INTO gates (id, task_id, stage, gate, prompt, expected_outputs, answers, presented, mode, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
  ).run(
    p.gateId,
    event.taskId,
    event.stage ?? "",
    p.gate,
    p.prompt,
    p.expectedOutputs,
    p.answers ? JSON.stringify(p.answers) : null,
    p.presented,
    p.mode,
    at,
  );
}

/** Writes the answer into the gate's row; the gate must still be open. */
function answerGateRow(
  db: DatabaseSync,
  event: EventOf<"gate.answered">,
  at: number,
): void {
  const p = event.payload;
  const info = db
    .prepare(
      `UPDATE gates SET status = 'answered', answer_choice = ?, answer_text = ?, answered_at = ?, answered_by = ?,
               answered_via = ?, delegate = ? WHERE id = ? AND status = 'open'`,
    )
    .run(
      p.choice ?? null,
      p.text ?? null,
      at,
      p.by,
      p.channel,
      p.delegate ?? null,
      p.gateId,
    );
  if (Number(info.changes) !== 1)
    throw new Error(`gate ${p.gateId} is not open`);
}

/** Opens the gate's row again and clears the answer it held (decision 254). */
function reopenGateRow(
  db: DatabaseSync,
  event: EventOf<"gate.reopened">,
): void {
  const info = db
    .prepare(
      `UPDATE gates SET status = 'open', answer_choice = NULL, answer_text = NULL, answered_at = NULL,
               answered_by = NULL, answered_via = NULL, delegate = NULL WHERE id = ?`,
    )
    .run(event.payload.gateId);
  if (Number(info.changes) !== 1)
    throw new Error(`unknown gate ${event.payload.gateId}`);
}

const jsonOrNull = (
  value: TaskTrigger | FactorySourceRecord | undefined,
): string | null => (value === undefined ? null : JSON.stringify(value));

function insertTask(
  db: DatabaseSync,
  { taskId, payload }: EventOf<"task.created">,
  at: number,
): void {
  db.prepare(
    `INSERT INTO tasks (id, request, status, ticket, name, stand_in, started_by, factory_source,
                        entry_stage, position, created_at, updated_at)
         VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    taskId,
    payload.request,
    payload.ticket ?? null,
    payload.name ?? null,
    payload.nameFrom === "derived" ? 1 : null,
    jsonOrNull(payload.trigger),
    jsonOrNull(payload.factorySource),
    payload.entryStage ?? null,
    JSON.stringify(payload.position),
    at,
    at,
  );
}

/** Notes the end the task reached for the next runner to look at. */
function checkEnd(db: DatabaseSync, { taskId, seq }: OfsEvent): void {
  db.prepare(
    "INSERT OR REPLACE INTO ends_to_check (task_id, seq) VALUES (?, ?)",
  ).run(taskId, seq);
}

function setTask(
  db: DatabaseSync,
  taskId: string,
  fields: Record<string, SQLInputValue>,
  at: number,
): void {
  const entries = Object.entries(fields);
  const sql = `UPDATE tasks SET ${entries.map(([k]) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`;
  const info = db
    .prepare(sql)
    .run(...entries.map(([, value]) => value), at, taskId);
  if (Number(info.changes) !== 1) throw new Error(`unknown task ${taskId}`);
}
