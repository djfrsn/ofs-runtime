// @module-tag ordinary
/** The numbers of a task that was opened again: one task, counted by its last end, without the time between. */
import { expect, it } from "vitest";
import { completionTimes } from "../../src/numbers/completion-times.js";
import {
  finishedCount,
  numbersReport,
  taskNumbers,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const at = (
  type: string,
  time: string,
  payload: NumbersEvent["payload"] = {},
): NumbersEvent => ({ type, time: `2026-03-0${time}:00Z`, payload });

const LOG = [
  at("task.created", "1T10:00"),
  at("step.committed", "1T11:00", { status: "completed" }),
  at("task.reopened", "4T09:00", { round: 2, reason: "Main is red." }),
  at("step.committed", "4T09:30", { status: "completed" }),
];

it("counts it once, by its last end, with the time of its rounds", () => {
  const t = taskNumbers("t-1", LOG);
  expect(finishedCount([t])).toBe(1);
  expect(t.statusSince).toBe("2026-03-04T09:30:00Z");
  // One hour and then half an hour; the days it stood finished are no work on it.
  expect(completionTimes([t])).toEqual([{ taskId: "t-1", ms: 90 * 60_000 }]);
  const { total } = numbersReport([t]);
  expect(total.completed.value).toBe(1);
  expect(total.handKinds).toMatchObject([{ name: "reopened", value: 1 }]);
  expect(total.clean.share.value).toBe(0);
});

it("is no finished task while its next round goes on", () => {
  const t = taskNumbers("t-1", LOG.slice(0, 3));
  expect(t.status).toBe("queued");
  expect(finishedCount([t])).toBe(0);
});
