// @module-tag ordinary
/**
 * How the smaller findings are handed on (`factory/poll/findings.mjs`; docs/delivery.md, "The smaller
 * findings"): what of a task's log counts, when a batch starts, and that nothing is in two of them.
 */
import { describe, expect, it } from "vitest";
import { batchOf, leftBy } from "../../factory/poll/findings.mjs";
import type { Json } from "../../src/model/types.js";
import { expectOutcomes } from "../quality/outcomes.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-03-30T12:00:00Z");
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
const at = { now: NOW, since: NOW - 100 * HOUR };

const finding = (description: string, blocks = "none") => ({
  severity: "low",
  file: "src/a.ts",
  line: 3,
  description,
  blocks,
});
const accepted = (stage: string, outputs: { [name: string]: Json }) => ({
  type: "output.accepted",
  time: ago(50),
  stage,
  payload: { outputs },
});

/** The log of a task that ended `hours` ago with `count` notes of the review that approved it. */
const logWith = (hours: number, count: number, name = "note") => [
  accepted("review", {
    verdict: "changes_requested",
    findings: [finding("it was mended", "criterion")],
  }),
  accepted("review", {
    verdict: "approved",
    findings: Array.from({ length: count }, (_, n) => finding(`${name} ${n}`)),
  }),
  { type: "task.completed", time: ago(hours), payload: {} },
];

/** Tasks that ended so many hours ago with so many notes, and the batches that were started. */
function world(ended: Record<string, [hours: number, notes: number]>) {
  const tasks = Object.entries(ended).map(([id, [hours]]) => ({
    id,
    status: "completed",
    updatedAt: ago(hours),
  }));
  const logOf = (id: string) => logWith(...(ended[id] ?? [0, 0]), id);
  return { tasks, logOf };
}
const batch = (key: string, status: string) => ({
  id: "t-batch1",
  status,
  updatedAt: ago(0),
  trigger: { automation: "small-findings", key },
});

describe("what a task leaves", () => {
  it("AC3: is the notes of the review that approved it, and the tests that were flaky", () => {
    const log = [
      ...logWith(2, 1),
      accepted("mend", { flaky: ["test/a.test.ts > a (Windows)"] }),
      accepted("land", {
        note: "the landing check failed, and what failed passed when it was run again, so it was flaky: test/b.test.ts",
      }),
    ];
    expect(leftBy(log)).toEqual({
      at: ago(2),
      lines: [
        "flaky, failed and passed again on the same commit: test/a.test.ts > a (Windows)",
        "flaky, failed and passed again on the same commit: test/b.test.ts",
        "low, src/a.ts:3: note 0",
      ],
    });
  });
});

describe("the next batch", () => {
  it("AC3: is one item that names each finding with its task, once there are enough", () => {
    const { tasks, logOf } = world({ "t-one": [3, 6], "t-two": [2, 5] });
    const { item } = batchOf(tasks, logOf, at);
    expect(item?.key).toBe(ago(2));
    expect(item?.request).toContain("From task t-one:");
    expect(item?.request).toContain("- low, src/a.ts:3: t-two 4");
    expectOutcomes(item?.criteria);
  });

  it("waits for more, for a day at most", () => {
    const few = world({ "t-one": [3, 2] });
    expect(batchOf(few.tasks, few.logOf, at).item).toBeUndefined();
    const old = world({ "t-one": [25, 2] });
    expect(batchOf(old.tasks, old.logOf, at).item).toBeDefined();
  });

  it("is one at a time, and begins after the last one", () => {
    const { tasks, logOf } = world({
      "t-a": [9, 15],
      "t-b": [8, 15],
      "t-c": [7, 15],
    });
    const first = batchOf(tasks, logOf, at).item;
    expect(first?.request).not.toContain("t-b");
    const key = first?.key ?? "";
    expect(
      batchOf([...tasks, batch(key, "running")], logOf, at).item,
    ).toBeUndefined();
    // Also after one that failed: a person retries that one.
    const second = batchOf([...tasks, batch(key, "failed")], logOf, at).item;
    expect(second?.key).toBe(ago(8));
    expect(second?.request).not.toContain("t-a");
  });

  it("holds nothing from before the day the automation names", () => {
    const { tasks, logOf } = world({ "t-old": [101, 15] });
    expect(batchOf(tasks, logOf, at).item).toBeUndefined();
  });
});
