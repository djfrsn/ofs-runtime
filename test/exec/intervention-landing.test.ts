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
      "one that ended in words the runtime does not know",
      [start, accepted({ result: "other" })],
      true,
    ],
  ])("%s", (_name, events, may) => {
    expect(mayHaveLanded(log(...events), LAND)).toBe(may);
  });
});

describe("what a landing's run said, and a merge that is found after it", () => {
  const AT = "3ff98582eed3";
  /** Whether a merge the next run finds is recorded as somebody else's. */
  const recorded = (...before: NewEvent[]) =>
    mergedOutside(log(...before, start), "land", LAND, { result: "merged" })
      .length === 1;

  it.each([
    "landing: checks failed once on test; running them again",
    "landing: took in main, checks running again",
    "landing: the forge is working out whether the branch merges into main",
    "landing: the forge did not take https://forge.test/a/b/pull/1: not ready; asking again",
    "landing: another change is landing (task t-other1)",
    "landing: a task that mends the base goes first (task t-other1)",
    "landing: a change of the batch went away while it was checked, landing again",
    "landing: the check of 3 changes together failed, landing fewer of them next",
    "landing: gh could not read the pull request, asking again",
    "landing: main could not be fetched from origin, asking again",
    "landing: release/2.x moved while the change was checked, landing again",
    `landing: main at ${AT} fails the check too, without this change; trying again later`,
    "landing: origin did not say where the pull request's branch is, asking again",
    "landing: origin did not take the pull request's branch back to the commit it held, asking again",
    "waiting: a person must merge https://forge.test/a/b/pull/1",
  ])("is recorded after a wait that did nothing: %s", (note) => {
    expect(recorded(start, waited(note))).toBe(true);
  });

  it.each([
    "landing: in the merge queue, position 2, checks running",
    "landing: merging",
    "landing: the forge did not answer, asking again (timeout)",
    "landing: the forge is limiting requests (rate limit), asking again later",
    "landing: origin did not take the push or answer, asking again",
    "landing: this change's landing from before a restart is still ending, asking again",
  ])("is not after a wait that may have landed it: %s", (note) => {
    expect(recorded(start, waited(note))).toBe(false);
  });

  it.each(["behind", "failed", "broken"])(
    "is recorded after the result %s, whatever came before it",
    (result) => {
      const queued = waited("landing: in the merge queue");
      const ended = accepted({ result, reason: "why" });
      expect(recorded(start, ended)).toBe(true);
      expect(recorded(start, queued, start, ended)).toBe(true);
    },
  );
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
