/**
 * Whether a pull request found merged may have been merged by the task's own landing, read from
 * the runs of the landing in the log. Wherever the log leaves it open, nothing is recorded: a
 * merge of the runtime's own must never read as somebody's hand. The landing itself is run in
 * `test/runtime/intervention-noticed.test.ts`; these are the logs that are hard to bring about.
 */
import { describe, expect, it } from "vitest";
import {
  EVENT_SCHEMA_VERSION,
  newEvent,
  type NewEvent,
  type OfsEvent,
} from "../../src/exec/events.js";
import {
  mayHaveLanded,
  mergedOutside,
} from "../../src/exec/intervention-landing.js";
import type { Json } from "../../src/model/types.js";

const LAND = new Set(["land"]);
const at = { stage: "land" };

const schemaVersion: typeof EVENT_SCHEMA_VERSION = EVENT_SCHEMA_VERSION;

/** The events as a log holds them. */
const log = (...events: NewEvent[]): OfsEvent[] =>
  events.map(({ context, ...event }, i) =>
    Object.assign(event, {
      schemaVersion,
      id: `e-${i}`,
      seq: i + 1,
      time: "2026-03-01T12:00:00Z",
      factoryId: "f",
      taskId: "t-1",
      runId: "t-1/root",
      ...context,
    }),
  );

const start = newEvent(
  "command.started",
  { visit: 1, shell: "sh", command: "land", outputsFile: "o.json" },
  at,
);
const accepted = (outputs: Json) =>
  newEvent("output.accepted", { visit: 1, attempt: 1, outputs }, at);
const waited = (note: string) =>
  newEvent(
    "command.retry_scheduled",
    {
      visit: 1,
      run: 1,
      exitCode: 75,
      intervalSeconds: 60,
      dueAt: "2026-03-01T12:01:00Z",
      firstStartedAt: "2026-03-01T12:00:00Z",
      note,
    },
    at,
  );

describe("a landing's runs before the pull request is found merged", () => {
  it.each([
    ["none", [], false],
    [
      "one that waited for checks",
      [start, waited("landing: checks running")],
      false,
    ],
    [
      "one that queued it",
      [start, waited("landing: in the merge queue")],
      true,
    ],
    ["one that said nothing of its wait", [start, waited("")], true],
    ["one that was cut", [start], true],
    [
      "one that was cut, with another after it that waited",
      [start, start, waited("landing: checks running")],
      true,
    ],
    [
      "one that queued it and then found it out of the queue and behind",
      [
        start,
        waited("landing: in the merge queue"),
        start,
        accepted({ result: "behind" }),
      ],
      false,
    ],
    [
      "one that ended in words the runtime does not know",
      [start, accepted({ result: "other" })],
      true,
    ],
  ])("%s", (_name, events, may) => {
    expect(mayHaveLanded(log(...events), LAND)).toBe(may);
  });
});

describe("a landing that ends with the pull request merged", () => {
  const found = (outputs: Json, ...before: NewEvent[]) =>
    mergedOutside(log(...before, start), "land", LAND, outputs);

  it("tells of a merge outside only when it says neither how it checked nor a note", () => {
    const merged = { result: "merged", commit: "abc" };
    expect(found(merged)).toMatchObject([
      { payload: { kind: "merge", noticed: { in: "landing", commit: "abc" } } },
    ]);
    expect(found({ ...merged, checked: "abc" })).toEqual([]);
    expect(found({ ...merged, note: "who merged it is not known" })).toEqual(
      [],
    );
    expect(found({ result: "queued" })).toEqual([]);
    expect(found(merged, start)).toEqual([]);
  });

  it("says nothing of a stage that is no landing", () => {
    expect(
      mergedOutside(log(start), "build", LAND, { result: "merged" }),
    ).toEqual([]);
  });
});
