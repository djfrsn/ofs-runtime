/**
 * A failed task a person finished by hand (`ofs resolve`, decision 335) in the numbers:
 * it stays counted as failed, and how many of the failures are resolved is a number of its own.
 */
import { describe, expect, it } from "vitest";
import {
  numbersReport,
  taskNumbers,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const ev = (
  type: string,
  time: string,
  extra: Partial<NumbersEvent> = {},
): NumbersEvent => ({ type, time, taskId: "t-1", ...extra });

const failedAt = (time: string): NumbersEvent[] => [
  ev("task.created", "2026-03-01T10:00:00Z"),
  ev("task.failed", time, { payload: { reason: "visit limit" } }),
  ev("step.committed", time, { payload: { status: "failed" } }),
];

const resolvedEvent = (time: string, note = "merged by hand") =>
  ev("task.resolved", time, {
    payload: { note, by: "human", channel: "cli" },
  });

const retriedAt = (time: string) =>
  ev("task.retried", time, { payload: { position: {} } });

describe("a resolved failure in the numbers", () => {
  it("is still a failure, and is counted again as a resolved one", () => {
    const t = taskNumbers("t-1", [
      ...failedAt("2026-03-01T11:00:00Z"),
      resolvedEvent("2026-03-02T09:00:00Z"),
    ]);
    expect(t.status).toBe("failed");
    expect(t.resolved).toBe(true);
    const total = numbersReport([t], {}).total;
    expect(total.failed.value).toBe(1);
    expect(total.failed.tasks).toEqual(["t-1"]);
    expect(total.failedResolved.value).toBe(1);
    expect(total.failedResolved.tasks).toEqual(["t-1"]);
    expect(total.completed.value).toBe(0);
    // The resolution is not a terminal event: the task still counts by the time it failed.
    expect(total.tasks).toBe(1);
    expect(t.statusSince).toBe("2026-03-01T11:00:00Z");
  });

  it("counts one the runtime resolved in the same number as one a person did", () => {
    const failed = failedAt("2026-03-01T11:00:00Z");
    const time = "2026-03-02T09:00:00Z";
    const found = ev("task.resolved", time, {
      payload: { note: "its work is in main", by: "runtime" },
    });
    const total = numbersReport(
      [
        taskNumbers("t-1", [...failed, resolvedEvent(time)]),
        taskNumbers("t-2", [...failed, found]),
      ],
      {},
    ).total;
    expect(total.failedResolved.value).toBe(2);
    expect(total.failedResolved.tasks).toEqual(["t-1", "t-2"]);
  });

  it("counts an unresolved failure in neither the resolved count nor the completed one", () => {
    const t = taskNumbers("t-1", failedAt("2026-03-01T11:00:00Z"));
    expect(t.resolved).toBe(false);
    const total = numbersReport([t], {}).total;
    expect(total.failed.value).toBe(1);
    expect(total.failedResolved.value).toBe(0);
    expect(total.failedResolved.tasks).toEqual([]);
  });

  it("stops counting a resolution a retry ended, and counts the retry", () => {
    const t = taskNumbers("t-1", [
      ...failedAt("2026-03-01T11:00:00Z"),
      resolvedEvent("2026-03-02T09:00:00Z"),
      retriedAt("2026-03-03T09:00:00Z"),
      ev("task.failed", "2026-03-03T10:00:00Z", {
        payload: { reason: "again" },
      }),
      ev("step.committed", "2026-03-03T10:00:00Z", {
        payload: { status: "failed" },
      }),
    ]);
    expect(t.resolved).toBe(false);
    expect(t.retries).toBe(1);
    const total = numbersReport([t], {}).total;
    expect(total.failed.value).toBe(1);
    expect(total.failedResolved.value).toBe(0);
  });

  it("counts the last resolution only once, however often it was recorded", () => {
    const t = taskNumbers("t-1", [
      ...failedAt("2026-03-01T11:00:00Z"),
      resolvedEvent("2026-03-02T09:00:00Z", "first"),
      resolvedEvent("2026-03-02T10:00:00Z", "second"),
    ]);
    expect(t.resolved).toBe(true);
    expect(numbersReport([t], {}).total.failedResolved.value).toBe(1);
  });

  it("does not count a cancelled task a person resolved among the failures", () => {
    const t = taskNumbers("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      ev("task.cancelled", "2026-03-01T11:00:00Z", {
        payload: { reason: "superseded", by: "human", channel: "cli" },
      }),
      resolvedEvent("2026-03-02T09:00:00Z"),
    ]);
    const total = numbersReport([t], {}).total;
    expect(total.cancelled.value).toBe(1);
    expect(total.failed.value).toBe(0);
    expect(total.failedResolved.value).toBe(0);
  });
});
