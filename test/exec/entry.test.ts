/**
 * `src/exec/index.ts` is the module's entry, and `docs/events.md` reads the log through it: the
 * reading API it documents is exported there and gives the same text as the module it re-exports.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  newEvent,
  normalizeEvents,
  readTaskLog,
  renderLogJsonl,
  renderLogText,
  renderTrace,
  rootRunId,
  Store,
} from "../../src/exec/index.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-exec-entry-")),
);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the reading API of docs/events.md, through src/exec/index.ts", () => {
  it("reads a task's log and renders it as JSON Lines, text and a deterministic trace", () => {
    const store = Store.open(
      { name: "entry-factory", root: join(root, "factory") },
      { env: { OFS_HOME: join(root, "home") } },
    );
    try {
      const taskId = "t-entry1";
      store.append(
        taskId,
        [
          newEvent("task.created", {
            request: "Say hello.",
            position: { stack: [], phase: { kind: "done" } },
          }),
          newEvent("runner.started", { runner: "r-1" }),
        ],
        { runId: rootRunId(taskId) },
      );
      const events = readTaskLog(store, taskId);
      expect(events.map((e) => e.type)).toEqual([
        "task.created",
        "runner.started",
      ]);
      expect(renderLogJsonl(events).trimEnd().split("\n")).toHaveLength(2);
      expect(renderLogText(events)).toMatch(/#\d+ runner started\n$/);
      expect(renderTrace(events)).toBe('task created: "Say hello."\n');
      expect(normalizeEvents(events)).toMatchObject([
        { n: 1, taskId: "T1" },
        { n: 2, payload: { runner: "R" } },
      ]);
    } finally {
      store.close();
    }
  });
});
