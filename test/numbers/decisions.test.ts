/**
 * The numbers of recorded decisions (docs/ui.md, "Numbers"; `x-ofs.decisions`): per task how
 * many its stages recorded and how many an answer at a gate named by id, read from
 * `output.accepted` and `gate.answered`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DECISION_DEFINITIONS,
  NUMBER_DEFINITIONS,
  numbersReport,
  REPORT_EVENT_TYPES,
  taskNumbers,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const event = (
  taskId: string,
  type: string,
  payload: NumbersEvent["payload"],
): NumbersEvent => ({ type, time: "2026-03-01T10:00:00Z", taskId, payload });

const accepted = (taskId: string, ids: string[], declared = true) => {
  const outputs = { decisions: ids.map((id) => ({ id, chosen: "x" })) };
  const payload = { visit: 1, attempt: 1, outputs };
  return event(
    taskId,
    "output.accepted",
    declared ? { ...payload, decisions: true } : payload,
  );
};

const answered = (taskId: string, text: string) =>
  event(taskId, "gate.answered", { gateId: "g-1", by: "human", text });

const done = (taskId: string) =>
  event(taskId, "step.committed", { status: "completed" });

/** Two recorded, a rework that names D2 twice and an id nobody recorded, then a third. */
const reworked = taskNumbers("t-reworked", [
  event("t-reworked", "task.created", {}),
  answered("t-reworked", "D1 named before it exists counts for nothing."),
  accepted("t-reworked", ["D1", "D2"]),
  answered("t-reworked", "D2 is wrong, and D2 again; D9 is no decision."),
  accepted("t-reworked", ["D3"]),
  answered("t-reworked", "D2 once more, and AD3 is no id."),
  done("t-reworked"),
]);

/** A stage that never declared decisions and calls an output `decisions`. */
const plain = taskNumbers("t-plain", [
  event("t-plain", "task.created", {}),
  accepted("t-plain", ["D1"], false),
  answered("t-plain", "D1"),
  done("t-plain"),
]);

describe("decision numbers", () => {
  it("counts per task what its stages recorded and what an answer named, each decision once", () => {
    expect(REPORT_EVENT_TYPES).toContain("output.accepted");
    expect(reworked.decisions).toEqual({ recorded: 3, named: 1 });
    expect(reworked.decisionIds).toEqual({ D1: false, D2: true, D3: false });
    expect(plain.decisions).toEqual({ recorded: 0, named: 0 });
  });

  it("sums them in the report, names the tasks behind each, and takes the mean over every task", () => {
    const { decisions } = numbersReport([reworked, plain], {}).total;
    expect(decisions).toEqual({
      recorded: { count: { value: 3, tasks: ["t-reworked"] }, mean: 1.5 },
      named: { count: { value: 1, tasks: ["t-reworked"] }, mean: 0.5 },
    });
    expect(numbersReport([], {}).total.decisions.recorded).toEqual({
      count: { value: 0, tasks: [] },
      mean: null,
    });
  });

  it("docs/ui.md holds each definition as the code words it, and the page is sent them", () => {
    const doc = readFileSync(
      new URL("../../docs/ui.md", import.meta.url),
      "utf8",
    );
    for (const [key, definition] of Object.entries(DECISION_DEFINITIONS)) {
      expect(doc, key).toContain(definition);
      expect(NUMBER_DEFINITIONS).toHaveProperty(key, definition);
    }
  });
});
