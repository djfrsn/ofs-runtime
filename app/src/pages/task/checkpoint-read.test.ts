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
  NO_TARGET,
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

const until = read(readRunUntil(RUN_UNTIL));
const under = (choice: string, to?: string) =>
  read(runUntilOf(until, choice, to));

test("no target is chosen until a person picks one, as the command without --to, and each target is named for what it is", () => {
  const first = under("approve");
  expect(first.chosen).toBe(NO_TARGET);
  expect(first.targets).toEqual([
    {
      id: NO_TARGET,
      label: "Next gate",
      sub: "Spec · stops at spec-review",
      subKnown: "spec · stops at spec-review",
    },
    { id: "next", label: "Next stage", sub: "Spec", subKnown: "spec" },
    {
      id: "ready-for-review",
      label: "ready-for-review",
      sub: "Spec → Implement → Security check",
      subKnown: "spec → implement → security-check",
      recommended: true,
    },
    {
      id: "pull-request",
      label: "The pull request",
      sub: "through Review · ship still asks",
      subKnown: "through review · ship still asks",
    },
  ]);
  // What the file recommends is marked, never chosen for the person.
  expect(under("approve", "no such target").chosen).toBe(NO_TARGET);
  expect(under("approve", "next").chosen).toBe("next");
});

test("a target the answer cannot name is off with the runtime's sentence, and choosing it sends none", () => {
  const back = under("iterate", "ready-for-review");
  expect(back.chosen).toBe(NO_TARGET);
  expect(back.targets[2]).toEqual({
    id: "ready-for-review",
    label: "ready-for-review",
    sub: "Not with this answer",
    off: expect.stringContaining("does not come to checkpoint"),
  });
  expect(back.targets[0]?.sub).toBe("Triage · stops at scoping");
  // An answer that ends its task has no way, and neither has one the read does not know.
  expect(runUntilOf(until, "reject", undefined)).toBeUndefined();
  expect(runUntilOf(until, "no such answer", undefined)).toBeUndefined();
  // At a gate that takes any words the one entry is the answer's.
  const words = read(
    readRunUntil({
      gate: "ask",
      answers: [
        { without: { steps: [], standing: "pull-request" }, targets: [] },
      ],
    }),
  );
  expect(runUntilOf(words, "", undefined)?.targets).toEqual([
    {
      id: NO_TARGET,
      label: "Keep the pull request",
      sub: "to the end",
      subKnown: "to the end",
    },
  ]);
});

test("the way under a choice says what becomes of each step, and never calls a gate answered ahead a person's answer", () => {
  const to = (id?: string) =>
    under("approve", id).steps.map(({ name, does }) => `${name}:${does}`);
  expect(to().slice(0, 3)).toEqual([
    "spec:runs",
    "spec-review:stops-for-you",
    "spec-done:later",
  ]);
  expect(to("next").slice(0, 3)).toEqual([
    "spec:stops-here",
    "spec-review:preapproved",
    "spec-done:later",
  ]);
  expect(to("ready-for-review").slice(0, 7)).toEqual([
    "spec:runs",
    "spec-review:preapproved",
    "spec-done:passes",
    "implement:runs",
    "security-check:runs",
    "ready-for-review:stops-here",
    "review:later",
  ]);
  const end = under("approve", "pull-request");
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
  const none = under("approve");
  expect(none.summary).toBe(
    "1 stage runs. The task stops at the gate spec-review.",
  );
  expect(none.steps[1]?.sub).toBe(
    "This answer names no target, so the task asks you here.",
  );
  expect(under("approve", "next").summary).toBe(
    "1 stage runs and spec-review is pre-approved. The task stops when the stage Spec has ended.",
  );
  expect(under("approve", "next").summaryKnown).toBe(
    "1 stage runs and spec-review is pre-approved. The task stops when the stage spec has ended.",
  );
  expect(under("approve", "ready-for-review").summary).toBe(
    "3 stages run and spec-review is pre-approved. The task stops at the checkpoint ready-for-review.",
  );
});

test("a way that forks says that the task decides it, and a gate no approval answers says why it asks", () => {
  const forked = read(
    readRunUntil({
      gate: "plan_ok",
      answers: [
        {
          choice: "yes",
          without: { steps: [] },
          targets: [
            {
              to: "built",
              kind: "checkpoint",
              branches: true,
              steps: [
                { name: "build", kind: "stage", does: "runs" },
                { name: "docs", kind: "stage", does: "runs" },
                { name: "docs_ok", kind: "gate", does: "stops" },
              ],
            },
          ],
        },
      ],
    }),
  );
  const view = read(runUntilOf(forked, "yes", "built"));
  expect(view.summary).toBe(
    "Up to 2 stages run, as the task decides its way. The task stops at the gate docs_ok.",
  );
  expect(view.targets[1]?.sub).toBe("Build, Docs · stops at docs_ok");
  expect(view.steps[2]?.sub).toBe(
    "The factory's file lets no approval answer it, so the task asks you here.",
  );
  expect(runUntilOf(forked, "yes", undefined)?.summary).toBe(
    "The task runs to its end.",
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
