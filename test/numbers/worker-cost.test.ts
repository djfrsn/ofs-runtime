/**
 * What the numbers split by worker say of the cost of a worker's tasks, which the page of one
 * worker draws (docs/ui/workers.md): the count of a group is every task that ended, and the median
 * is of the completed ones that reported a cost, with those tasks named behind it. So a worker
 * whose tasks all failed has tasks and no median, and one whose tasks report a cost on some turns
 * only has a median that is a lower bound, with the turns that reported none counted.
 */
import { describe, expect, it } from "vitest";
import {
  numbersReport,
  taskNumbers,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const ev = (
  taskId: string,
  type: string,
  minute: number,
  extra: Partial<NumbersEvent> = {},
): NumbersEvent => ({
  type,
  time: `2026-03-01T10:${String(minute).padStart(2, "0")}:00Z`,
  taskId,
  ...extra,
});

/** A task of `worker` with one stage turn for each entry of `costs`, ended as `status`. */
function task(
  id: string,
  worker: string,
  costs: readonly (number | undefined)[],
  status: "completed" | "failed",
) {
  return taskNumbers(id, [
    ev(id, "task.created", 0),
    ...costs.map((costUsd, turn) =>
      ev(id, "turn.completed", turn + 1, {
        worker,
        payload: {
          kind: "stage",
          usage: costUsd === undefined ? {} : { costUsd },
        },
      }),
    ),
    ev(id, "step.committed", 30, { payload: { status } }),
  ]);
}

const groupOf = (worker: string, tasks: ReturnType<typeof task>[]) =>
  numbersReport(tasks, { split: "worker" }).groups.find(
    (group) => group.key === worker,
  );

describe("the cost of a worker's tasks", () => {
  it("has no median, and no task behind one, when none of its tasks was completed with a cost", () => {
    const group = groupOf("implementer", [
      task("t-1", "implementer", [0.4, 0.2], "failed"),
      task("t-2", "implementer", [0.3], "failed"),
      task("t-3", "implementer", [undefined], "completed"),
    ]);
    expect(group?.tasks).toBe(3);
    expect(group?.cost.median).toEqual({ value: null, tasks: [] });
    expect(group?.cost.tasksNotReported.value).toBe(1);
  });

  it("has the median of the completed tasks that reported one, and counts the turns that reported none", () => {
    const group = groupOf("reviewer", [
      task("t-1", "reviewer", [0.5, undefined], "completed"),
      task("t-2", "reviewer", [1, 0.5], "completed"),
      task("t-3", "reviewer", [0.9], "failed"),
    ]);
    expect(group?.tasks).toBe(3);
    expect(group?.cost.median).toEqual({ value: 1, tasks: ["t-1", "t-2"] });
    expect(group?.cost.turnsNotReported).toEqual({ value: 1, tasks: ["t-1"] });
  });
});
