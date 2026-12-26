// @module-tag data
/**
 * A log written before `actor` existed (docs/events.md, "Who caused an event"): `ofs show`,
 * `ofs log` and `ofs verify` read it, and the two that print it print what they printed then.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "./helpers.js";
import {
  scratchHome,
  startKeyed,
  stateDbOf,
  type Scratch,
} from "./ticket-helpers.js";
import { olderStore, tamper } from "./verify-helpers.js";

const temp = useTemp();

/** Rewrites the log, and the one cached copy of an event, as an older version wrote them. */
function forgetActors(s: Scratch): void {
  tamper(stateDbOf(s), [
    "DROP TRIGGER events_no_update",
    "UPDATE events SET body = json_remove(body, '$.payload.actor')",
    // That version derived no name from the request either (1131).
    "UPDATE events SET body = json_remove(body, '$.payload.name', '$.payload.nameFrom') WHERE type = 'task.created'",
    "UPDATE tasks SET resolved = json_remove(resolved, '$.actor') WHERE resolved IS NOT NULL",
  ]);
  olderStore(stateDbOf(s));
}

/** The lines `pattern` matches, with every time, number and id replaced. */
function lines(text: string, pattern: RegExp): string[] {
  return text
    .split("\n")
    .filter((line) => pattern.test(line))
    .map((line) =>
      line
        .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")
        .replaceAll(/#\d+/g, "#<n>")
        .replaceAll(/\b([gt])-[a-z0-9]{4,16}\b/g, "$1-<id>"),
    );
}

const out = async (s: Scratch, ...args: string[]): Promise<string> => {
  const run = await s.run(args);
  expect(run.code, run.err).toBe(0);
  return run.out;
};

describe("a log without actors", () => {
  it("is shown by ofs show and ofs log as before, and verifies", async () => {
    const s = await scratchHome(temp, "old");
    const id = await startKeyed(s, "make a change");
    await out(s, "cancel", id, "--reason", "not needed");
    await out(s, "resolve", id, "--note", "done by hand");
    forgetActors(s);

    const log = await out(s, "log", id);
    expect(lines(log, /task created|cancelled|resolved/)).toEqual([
      '<time> #<n> task created: "make a change"',
      '<time> #<n>   task cancelled by human via cli: "not needed"',
      '<time> #<n>   task resolved by human via cli: "done by hand"',
    ]);
    const shown = await out(s, "show", id);
    // Every line but the four that hold a path or a digest of this scratch home.
    expect(
      lines(
        shown,
        /^(?!task |  factory digest: |  workspace: |  scratch folder: )./,
      ),
    ).toEqual([
      "  request: make a change",
      "  status: cancelled (not needed)",
      "  resolved: done by hand (by human at <time>)",
      "  position: root: wait implement",
      "  factory read from: the working tree (not in a git repository)",
      "  cost: not reported (1 turn)",
      "  agent time: 1m over 1 turn, none of it in tool calls; 1m from start to end",
      "  workers:",
      "    implement, visit 1: implementer on claude-code/test-model, 1 turn",
      "  reported effort: not reported on 1 turn",
      "    #<n> stage implement, visit 1, attempt 1: claude-code/test-model, effort not reported",
      "  outputs:",
      '    implement (visit 1): {"summary":"wrote change.txt"}',
    ]);

    expect(await out(s, "log", id, "--json")).not.toContain('"actor"');
    expect(await out(s, "show", id, "--json")).not.toMatch(
      /"(actor|createdBy)"/,
    );
    await out(s, "verify", id);
  });

  it("has its documents by a person, where a log with actors names the actor alone", async () => {
    const s = await scratchHome(temp, "attached");
    writeFileSync(join(s.home, "spec.md"), "# Spec\n");
    const started = await cli(
      ["run", "work", "--factory", s.factory, "--attach", "spec.md"],
      {
        home: s.home,
        cwd: s.home,
        driverFactory: fakeDrivers().factory,
        env: { CLAUDECODE: "1" },
      },
    );
    expect(started.code, started.err).toBe(0);
    const id = taskIdFrom(started.out);
    const document = async () =>
      lines(await out(s, "show", id), /^ {4}spec\.md /);
    expect(await document()).toEqual([
      "    spec.md (markdown, 7 bytes, version 1, by agent via cli): Spec",
    ]);
    forgetActors(s);
    expect(await document()).toEqual([
      "    spec.md (markdown, 7 bytes, version 1, by a person): Spec",
    ]);
  });
});
