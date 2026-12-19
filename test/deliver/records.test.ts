/**
 * The record every reader of a task carries for its delivery (docs/delivery.md): read from the
 * log — the last `deliver.pull_request` — and mapped into the MCP task record.
 */
import { describe, expect, it } from "vitest";
import { taskDelivery } from "../../src/deliver/state.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { agentTask } from "../../src/mcp/records.js";
import type { TaskSummary } from "../../src/runtime/records.js";

/** A `deliver.pull_request` event as the store returns it. */
function delivered(
  seq: number,
  action: "opened" | "updated",
  number: number,
): OfsEvent {
  return {
    schemaVersion: 1,
    id: `e-${seq}`,
    seq,
    time: `2026-01-01T00:00:0${seq}.000Z`,
    factoryId: "f",
    taskId: "t-1",
    runId: "t-1/root",
    type: "deliver.pull_request",
    payload: {
      visit: 1,
      attempt: 1,
      action,
      url: `https://github.com/example/demo-app/pull/${number}`,
      number,
      base: "main",
      head: "ofs/t-1",
      commit: "a".repeat(40),
      draft: false,
    },
  };
}

const summary: TaskSummary = {
  factory: { id: "f", name: "demo" },
  id: "t-1",
  request: "Add the greeting",
  status: "completed",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:03.000Z",
};

describe("the delivery of a task", () => {
  it("is the last pull request its log holds", () => {
    const found = taskDelivery([
      delivered(1, "opened", 7),
      delivered(2, "updated", 7),
    ]);
    expect(found).toMatchObject({
      number: 7,
      action: "updated",
      base: "main",
      head: "ofs/t-1",
      at: "2026-01-01T00:00:02.000Z",
    });
  });

  it("is absent for a task that delivered nothing", () => {
    expect(taskDelivery([])).toBeUndefined();
    expect(agentTask(summary).pullRequest).toBeUndefined();
  });

  it("reaches the MCP task record", () => {
    const delivery = taskDelivery([delivered(1, "opened", 7)]);
    expect(delivery).toBeDefined();
    if (delivery === undefined) return;
    expect(agentTask({ ...summary, delivery }).pullRequest).toEqual({
      url: "https://github.com/example/demo-app/pull/7",
      number: 7,
      base: "main",
      draft: false,
    });
  });
});
