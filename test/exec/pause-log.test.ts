// @module-tag data
/** The lines of `ofs log` for a pause, a stop and a resume of a task, and for the step a stop cut. */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { renderLogText } from "../../src/exec/log.js";
import { describePauseEvent } from "../../src/exec/pause.js";
import { Store } from "../../src/exec/store.js";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-pause-log-")));
const store = Store.open(
  { name: "log-factory", root: join(root, "factory") },
  { env: { OFS_HOME: join(root, "home") } },
);
afterAll(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

const given = { by: "dana", channel: "cli" };
const running = { step: "turn", stage: "implement" };

it("says what a pause let end and what a stop cut, who gave it and the note", () => {
  const events = [
    newEvent("task.paused", { ...given, how: "pause", running }),
    newEvent("task.paused", { ...given, how: "stop", running }),
    newEvent("task.paused", { ...given, how: "pause" }),
    newEvent("task.paused", { ...given, how: "stop" }),
    newEvent("work.stopped", { during: "turn", reason: "stopped" }),
    newEvent("task.resumed", {
      by: "delegate",
      delegate: "bot",
      channel: "cli",
      note: "go on",
    }),
  ];
  const stored = store.append("t-abc123", events, {
    runId: rootRunId("t-abc123"),
  });
  const text = renderLogText(stored);
  for (const line of [
    "task paused after the agent's turn of stage implement by dana via cli",
    "task stopped during the agent's turn of stage implement by dana via cli",
    "turn stopped: the task was stopped",
    'task resumed by bot (delegate) via cli: "go on"',
  ])
    expect(text).toContain(line);
  // Where nothing ran, a stop was a pause.
  expect(stored.slice(2, 4).map((event) => describePauseEvent(event))).toEqual([
    "task paused by dana via cli",
    "task paused by dana via cli",
  ]);
});
