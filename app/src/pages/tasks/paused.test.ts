// @module-tag ordinary
/** How the list says that somebody paused or stopped a task. */
import { expect, test } from "vitest";
import { madeUpCost, madeUpId } from "../../data/made-up.ts";
import { listOf } from "./model.ts";
import type { TaskData } from "./reads.ts";

const since = "2026-01-15T10:00:00.000Z";
const task = (other: Partial<TaskData>): TaskData => ({
  factory: { id: madeUpId("storefront", 0), name: "storefront" },
  id: "t-1",
  title: "Made up",
  status: "running",
  createdAt: since,
  cost: madeUpCost(1),
  rework: 0,
  ...other,
});

test("a task somebody paused is under Held and says so, with who and the note", () => {
  const paused = (pausing?: true) =>
    task({
      status: "running",
      holds: [
        {
          kind: "paused",
          message: "paused since then",
          pause: { how: "pause", by: "human", note: "look first", pausing },
        },
      ],
    });
  const [still, ends] = listOf({
    now: since,
    tasks: [paused(), paused(true)],
    factories: [],
    stages: [],
    runtimeAlive: true,
    definitions: { rework: "" },
  });
  expect(still?.tab).toBe("held");
  expect(still?.row).toMatchObject({
    mark: "held",
    state: "Paused",
    pill: { state: "held", word: "Paused" },
  });
  expect(still?.row.pill?.detail).toMatch(/^Paused by .*: look first$/);
  expect(ends?.tab).toBe("held");
  expect(ends?.row.pill?.word).toBe("Pausing");
});
