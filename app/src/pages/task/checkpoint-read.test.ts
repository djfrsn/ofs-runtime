/** What the pages will make of the reads for checkpoints, over the made-up answers the workbench draws. */
import { expect, test } from "vitest";
import { minutesAgo } from "../../data/made-up.ts";
import {
  paneOf,
  passedOf,
  pathNotesOf,
  preApprovedOf,
  readBlueprintCheckpoints,
  readRunUntil,
  readTaskCheckpoints,
  runUntilOf,
  stopOf,
} from "./checkpoint-read.ts";
import {
  BLUEPRINT_CHECKPOINTS,
  NOTHING_PASSED,
  RUN_UNTIL,
  STOPPED,
} from "./seed-checkpoint.ts";

const NOW = minutesAgo(0);

function read<T>(data: T | undefined): T {
  if (data === undefined) throw new Error("not read");
  return data;
}

test("an answer that is none is read as nothing, and one part of a task's answer that cannot be read as an empty list", () => {
  expect(readRunUntil({ gate: "scoping" })).toBeUndefined();
  expect(readRunUntil(undefined)).toBeUndefined();
  expect(readBlueprintCheckpoints("no")).toBeUndefined();
  expect(readTaskCheckpoints({ preApproved: "none", reached: 3 })).toEqual({
    preApproved: [],
    reached: [],
  });
});

test("the target the file recommends is chosen until a person picks one, and each is named for what it is", () => {
  const until = read(readRunUntil(RUN_UNTIL));
  const first = runUntilOf(until, undefined);
  expect(first.chosen).toBe("ready-for-review");
  expect(first.targets).toEqual([
    { id: "next", label: "Next stage", sub: "spec · stops at spec-review" },
    {
      id: "ready-for-review",
      label: "ready-for-review",
      sub: "spec → implement → security-check",
      recommended: true,
    },
    {
      id: "end",
      label: "The pull request",
      sub: "through review · ship still asks",
    },
  ]);
  expect(runUntilOf(until, "no such target").chosen).toBe("ready-for-review");
});

test("the way under a choice says what becomes of each step, and never calls a gate answered ahead a person's answer", () => {
  const until = read(readRunUntil(RUN_UNTIL));
  const to = (id: string) =>
    runUntilOf(until, id).steps.map(({ name, does }) => `${name}:${does}`);
  expect(to("next")).toEqual([
    "spec:runs",
    "spec-review:stops-for-you",
    "spec-done:later",
    "implement:later",
    "security-check:later",
    "ready-for-review:later",
    "review:later",
    "ship:stops-for-you",
    "pull-request:later",
  ]);
  expect(to("ready-for-review").slice(0, 6)).toEqual([
    "spec:runs",
    "spec-review:preapproved",
    "spec-done:passes",
    "implement:runs",
    "security-check:runs",
    "ready-for-review:stops-here",
  ]);
  const end = runUntilOf(until, "end");
  expect(end.summary).toBe(
    "4 stages run and spec-review is pre-approved. The task stops at the gate ship.",
  );
  const ship = end.steps.find(({ name }) => name === "ship");
  expect(ship).toMatchObject({
    does: "stops-for-you",
    locked: true,
    sub: "Can't be pre-approved: it guards the push and any force push.",
  });
  const ahead = end.steps.find(({ does }) => does === "preapproved");
  expect(ahead?.sub).toBe("Answered by this approval and linked to it.");
  expect(runUntilOf(until, "next").summary).toBe(
    "1 stage runs. The task stops at the gate spec-review.",
  );
  expect(runUntilOf(until, "ready-for-review").summary).toBe(
    "3 stages run and spec-review is pre-approved. The task stops at the checkpoint ready-for-review.",
  );
});

test("a task's lines: the gate answered ahead names the answer it follows, and only a checkpoint it went past is one it passed", () => {
  const task = read(readTaskCheckpoints(STOPPED));
  expect(preApprovedOf(task)).toEqual([
    {
      name: "spec-review",
      at: "scoping",
      to: "ready-for-review",
      when: expect.any(String),
    },
  ]);
  expect(passedOf(task).map(({ name, words }) => [name, words])).toEqual([
    ["spec-done", "kept going: your answer runs to ready-for-review"],
  ]);
  expect(pathNotesOf(task)).toEqual({
    preApproved: new Set(["spec-review"]),
    stoppedAt: "ready-for-review",
  });
});

test("the card of a task at a checkpoint counts what it did and says which gate still stops", () => {
  const stop = read(stopOf(read(readTaskCheckpoints(STOPPED)), NOW));
  expect(stop.name).toBe("ready-for-review");
  expect(stop.stopped).toBe("Stopped 4m ago");
  expect(stop.stats).toEqual([
    { label: "Stages run", value: "3" },
    { label: "Files changed", value: "5" },
    { label: "Checks", value: "12 of 12 passed" },
    { label: "Cost since scoping", value: "≥ $1.76" },
  ]);
  expect(stop.ahead.map(({ name, words }) => [name, words])).toEqual([
    ["review", "runs when you continue"],
    ["ship", "always stops for you · guards the push"],
    ["pull-request", "the PR opens after ship"],
  ]);
  expect(stop.stillStops).toBe("ship");
  expect(stop.iterate).toBe("implement");
  expect(
    stopOf(read(readTaskCheckpoints(NOTHING_PASSED)), NOW),
  ).toBeUndefined();
});

test("a cost no turn reported and a stop where no check ran say so", () => {
  const task = read(
    readTaskCheckpoints({
      ...STOPPED,
      stop: {
        ...STOPPED.stop,
        cost: { usd: null },
        checks: { passed: 0, total: 0 },
      },
    }),
  );
  const values = read(stopOf(task, NOW)).stats.map(({ value }) => value);
  expect(values.slice(2)).toEqual(["None ran", "Not reported"]);
});

test("a blueprint's checkpoints say where each stands and how many tasks stopped at it", () => {
  const pane = paneOf(read(readBlueprintCheckpoints(BLUEPRINT_CHECKPOINTS)));
  expect(pane.checkpoints).toEqual([
    {
      name: "spec-done",
      place: "after spec-review · before implement",
      count: "2 tasks",
    },
    {
      name: "ready-for-review",
      place: "after security-check · before review",
      count: "5 tasks",
    },
    {
      name: "pull-request",
      place: "after ship · once the PR is open",
      count: "1 task",
    },
  ]);
  expect(pane.gates.map(({ gate, rule }) => [gate, rule])).toEqual([
    ["scoping", "no"],
    ["spec-review", "yes"],
    ["ship", "never"],
  ]);
  expect(pane.file).toBe("factory.yaml");
  expect(pane.text).toContain("ready-for-review: { after: security-check }");
});
