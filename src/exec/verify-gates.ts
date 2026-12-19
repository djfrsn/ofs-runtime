/**
 * The gates of a task: the rows of the `gates` table against the `gate.opened` and
 * `gate.answered` events of its log. Part of `verify.ts`; it reads nothing and writes nothing of
 * its own.
 *
 * A gate is the row a person's answer lands in and the row the executor reads to let a task
 * leave a gate, so it is the row worth comparing most closely: which gates there are, where each
 * one belongs, and the answer each carries. An answer's text is reported by length and digest,
 * never printed.
 */
import {
  digestOf,
  digestText,
  kept,
  make,
  textDifference,
  valueDifference,
  type Difference,
  type DifferenceEvent,
  type DifferenceKind,
  type Draft,
  type LogIndex,
} from "./difference.js";
import type { GateState, TaskState } from "./rebuild.js";

const gateWhere = (gate: GateState): string =>
  `gate ${gate.id} (stage ${gate.stage}, gate ${gate.gate})`;

/** The row holds an answer: it says answered, or it carries one of an answer's fields. */
const hasAnswer = (gate: GateState): boolean =>
  gate.status === "answered" ||
  gate.choice !== undefined ||
  gate.text !== undefined ||
  gate.answeredBy !== undefined ||
  gate.delegate !== undefined;

/** A gate's answer in words: its text by digest only, never its content. */
function answerText(gate: GateState): string {
  const parts: string[] = [gate.status];
  if (gate.choice !== undefined)
    parts.push(`choice ${JSON.stringify(gate.choice)}`);
  if (gate.text !== undefined)
    parts.push(`text (${digestText(digestOf(gate.text))})`);
  if (gate.answeredBy !== undefined)
    parts.push(`by ${JSON.stringify(gate.answeredBy)}`);
  if (gate.delegate !== undefined)
    parts.push(`delegate ${JSON.stringify(gate.delegate)}`);
  if (gate.channel !== undefined)
    parts.push(`channel ${JSON.stringify(gate.channel)}`);
  return parts.join(", ");
}

function gateDraft(
  kind: DifferenceKind,
  gate: GateState,
  field: string,
  event: DifferenceEvent | undefined,
  note?: string,
): Draft {
  return {
    kind,
    field: `${gateWhere(gate)} ${field}`,
    gateId: gate.id,
    event,
    note,
  };
}

/** The answer of a gate that both sides agree was answered, field by field. */
function compareAnswer(
  row: GateState,
  log: GateState,
  answered: DifferenceEvent | undefined,
): Array<Difference | undefined> {
  return [
    valueDifference(
      gateDraft("gate-answer-differs", log, "status", answered),
      row.status,
      log.status,
    ),
    valueDifference(
      gateDraft("gate-answer-differs", log, "answer choice", answered),
      row.choice,
      log.choice,
    ),
    textDifference(
      gateDraft("gate-answer-differs", log, "answer text", answered),
      row.text,
      log.text,
    ),
    valueDifference(
      gateDraft("gate-answer-differs", log, "answered by", answered),
      row.answeredBy,
      log.answeredBy,
    ),
    valueDifference(
      gateDraft("gate-answer-differs", log, "answering delegate", answered),
      row.delegate,
      log.delegate,
    ),
    valueDifference(
      gateDraft("gate-answer-differs", log, "answer channel", answered),
      row.channel,
      log.channel,
    ),
  ];
}

/** One gate that both the rows and the log hold: where it belongs, and its answer. */
function compareGate(
  row: GateState,
  log: GateState,
  index: LogIndex,
): Difference[] {
  const opened = index.gateOpened.get(log.id);
  const answered = index.gateAnswered.get(log.id);
  const out: Array<Difference | undefined> = [
    valueDifference(
      gateDraft("gate-opened-differs", log, "stage", opened),
      row.stage,
      log.stage,
    ),
    valueDifference(
      gateDraft("gate-opened-differs", log, "name", opened),
      row.gate,
      log.gate,
    ),
    valueDifference(
      gateDraft("gate-opened-differs", log, "mode", opened),
      row.mode,
      log.mode,
    ),
  ];
  if (hasAnswer(row) && answered === undefined) {
    out.push(
      make(
        gateDraft(
          "gate-answered-without-event",
          log,
          "answer",
          opened,
          "the log holds no gate.answered event for this gate, so the answer was written into the table by something other than the runtime; the executor does not continue the task on it and opens the gate again (gate.reopened)",
        ),
        {
          table: answerText(row),
          log: "a gate that was opened and never answered",
        },
      ),
    );
  } else if (!hasAnswer(row) && answered !== undefined) {
    out.push(
      make(
        gateDraft(
          "gate-answer-not-in-table",
          log,
          "answer",
          answered,
          "the answer is in the log and not in the table, so the executor leaves the task waiting at a gate the person already answered",
        ),
        { table: answerText(row), log: answerText(log) },
      ),
    );
  } else {
    out.push(...compareAnswer(row, log, answered));
  }
  return out.filter(kept);
}

/** Every gate of the task: the rows, the gates the log opened, and the answers of both. */
export function compareGates(
  table: TaskState,
  log: TaskState,
  index: LogIndex,
): Difference[] {
  const fromLog = new Map(log.gates.map((gate) => [gate.id, gate]));
  const rows = new Set(table.gates.map((gate) => gate.id));
  const out: Difference[] = [];
  for (const row of table.gates) {
    const logged = fromLog.get(row.id);
    if (logged === undefined) {
      out.push(
        make(
          gateDraft(
            "gate-not-in-log",
            row,
            "row",
            undefined,
            "the log holds no gate.opened event with this id, so the row was not written by the runtime",
          ),
          { table: answerText(row), log: "no gate with this id" },
        ),
      );
      continue;
    }
    out.push(...compareGate(row, logged, index));
  }
  for (const gate of log.gates) {
    if (rows.has(gate.id)) continue;
    out.push(
      make(
        gateDraft(
          "gate-not-in-table",
          gate,
          "row",
          index.gateOpened.get(gate.id),
          "the gate was opened in the log and has no row, so the runtime cannot see it any more",
        ),
        { table: "no row", log: answerText(gate) },
      ),
    );
  }
  return out;
}
