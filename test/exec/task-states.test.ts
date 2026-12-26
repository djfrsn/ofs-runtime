// @module-tag ordinary
/**
 * How the parts of a task's states stand along a route through nested stages (docs/execution.md,
 * "States of a task"): `deliver` holds `code` and `check`, and `docs` and `wrapup` follow it.
 */
import { expect, it } from "vitest";
import type { TaskStatusValue } from "../../src/exec/events.js";
import type { JsonObject } from "../../src/model/types.js";
import { statesOf } from "../../src/exec/state-definitions.js";
import { taskStates } from "../../src/exec/state-routes.js";
import { Store } from "../../src/exec/store.js";
import {
  edgeChosen,
  markGiven,
  newTrace,
  type StageTrace,
  stageStarted,
} from "../../src/exec/task-states.js";
import { closeBeforeRemoval, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

const edges = (...to: string[]) => to.map((name) => ({ to: name }));

/** `wrapup` carries these settings. */
const blueprint = (ext: JsonObject) => ({
  root: {
    start: edges("deliver"),
    stages: {
      deliver: {
        name: "deliver",
        kind: "scope",
        to: edges("docs", "wrapup"),
        scope: {
          start: edges("code"),
          stages: {
            code: { name: "code", kind: "leaf", to: edges("check", "end") },
            check: { name: "check", kind: "leaf", to: edges("end", "code") },
          },
        },
      },
      docs: { name: "docs", kind: "leaf", to: edges("wrapup") },
      wrapup: {
        name: "wrapup",
        kind: "leaf",
        to: edges("end", "deliver"),
        ext,
      },
    },
  },
});

const STATES: JsonObject[] = [
  { name: "Checked", stages: ["check"] },
  { name: "Delivered", stages: ["deliver"] },
  { name: "Done", stages: ["docs", "wrapup"], marks: ["ci"] },
];

/** The standing of every part, by its name, and the last state reached. */
function reader(states = STATES, of: JsonObject = blueprint({})) {
  const store = Store.open(
    { name: "states", root: temp("root") },
    { env: { OFS_HOME: temp("home") } },
  );
  closeBeforeRemoval(() => store.close());
  const copy = store.putText(JSON.stringify({ blueprint: of }), { blob: true });
  return (trace: StageTrace, status: TaskStatusValue, digest = copy.sha256) => {
    const read = taskStates(
      store,
      status,
      { digest, states: statesOf({ "x-ofs": { states } }) },
      trace,
    );
    const parts = (read?.states ?? []).flatMap((state) => state.parts);
    return {
      reached: read?.reached,
      ...Object.fromEntries(parts.map(({ name, is }) => [name, is])),
    };
  };
}

it("follow the task into a stage that holds others, past those it leaves out, and back", () => {
  const read = reader();
  const trace = newTrace();
  const open = { check: "open", deliver: "open", docs: "open", wrapup: "open" };
  expect(read(trace, "queued")).toMatchObject(open);

  stageStarted(trace, "deliver");
  stageStarted(trace, "code");
  const working = { ...open, deliver: "running" };
  expect(read(trace, "running")).toMatchObject(working);

  // Out of the inner scope without a check: it can still be sent on to either stage.
  edgeChosen(trace, "code", "end");
  expect(read(trace, "waiting_gate")).toMatchObject({
    check: "not-needed",
    deliver: "waiting",
    docs: "open",
  });

  edgeChosen(trace, "deliver", "wrapup");
  const past = { check: "not-needed", deliver: "green", docs: "not-needed" };
  expect(read(trace, "queued")).toEqual({
    ...past,
    reached: "Delivered",
    wrapup: "waiting",
    ci: "open",
  });
  stageStarted(trace, "wrapup");
  expect(read(trace, "failed")).toMatchObject({ ...past, wrapup: "failed" });
  // Without the factory's edges nothing can be said to be left out.
  expect(read(trace, "running", "0".repeat(64))).toMatchObject({
    check: "open",
    docs: "open",
  });

  markGiven(trace, { mark: "ci", result: "green", commit: "c0ffee" });
  expect(read(trace, "running")).toMatchObject({ ci: "green" });
  edgeChosen(trace, "wrapup", "deliver");
  expect(read(trace, "running")).toEqual({
    ...working,
    reached: undefined,
    ci: "open",
  });
});

it("are not green for a stage left by a way that does not count, wherever that leads", () => {
  const read = reader([
    { name: "Checked", stages: [{ stage: "check", to: ["end"] }] },
    { name: "Done", stages: [{ stage: "wrapup", to: ["end"] }] },
  ]);
  let trace = newTrace();
  const pass = (from: string, to: string) => {
    stageStarted(trace, from);
    edgeChosen(trace, from, to);
  };
  // The check fails, and the task goes to a stage it has not been in.
  pass("check", "docs");
  expect(read(trace, "queued")).toMatchObject({
    reached: undefined,
    check: "failed",
  });
  // It stays so for good when the task is ended there.
  expect(read(trace, "cancelled")).toMatchObject({
    reached: undefined,
    check: "failed",
  });
  pass("check", "end");
  expect(read(trace, "running").reached).toBe("Checked");

  // The same after the work went back once, to a stage that the second way had left out.
  trace = newTrace();
  pass("deliver", "docs");
  pass("docs", "wrapup");
  pass("wrapup", "deliver");
  pass("deliver", "wrapup");
  pass("wrapup", "docs");
  expect(read(trace, "waiting_gate")).toMatchObject({
    reached: undefined,
    wrapup: "failed",
  });
});

it("wait for a stage that only an answer at a visit limit leads to", () => {
  // From `docs` the declared edges lead on to `wrapup`; `spare` comes only by the answer there.
  const { root } = blueprint({
    "x-ofs": { atVisitLimit: { accept: "spare" } },
  });
  const spare = { name: "spare", kind: "leaf", to: edges("end") };
  const read = reader([{ name: "Done", stages: ["spare"] }], {
    root: { ...root, stages: { ...root.stages, spare } },
  });
  const trace = newTrace();
  stageStarted(trace, "docs");
  expect(read(trace, "running")).toMatchObject({ spare: "open" });
});

it.each([[undefined], ["land"], ["end"]])(
  "leave out no stage while the work can only go back, whatever a visit limit accepts (%s)",
  (accept) => {
    const leaf = (name: string, ...to: string[]) => ({
      [name]: { name, kind: "leaf", to: edges(...to) },
    });
    const limit = accept !== undefined && {
      ext: { "x-ofs": { atVisitLimit: { accept } } },
    };
    const read = reader(
      [
        { name: "Tested", stages: ["build", "docs"] },
        { name: "Merged", stages: ["land"] },
      ],
      {
        root: {
          start: edges("build"),
          stages: {
            ...leaf("build", "check"),
            check: { ...leaf("check", "repair", "docs")["check"], ...limit },
            ...leaf("repair", "check"),
            ...leaf("docs", "land"),
            ...leaf("land", "end"),
          },
        },
      },
    );
    const trace = newTrace();
    stageStarted(trace, "build");
    edgeChosen(trace, "build", "check");
    stageStarted(trace, "check");
    edgeChosen(trace, "check", "repair");
    stageStarted(trace, "repair");
    expect(read(trace, "running")).toEqual({
      reached: undefined,
      build: "green",
      docs: "open",
      land: "open",
    });
  },
);

it("have the marks a retry of the last stage found, since no work before it is done again", () => {
  const read = reader();
  const trace = newTrace();
  stageStarted(trace, "wrapup");
  markGiven(trace, { mark: "ci", result: "green", commit: "c0ffee" });
  stageStarted(trace, "wrapup");
  expect(read(trace, "completed")).toMatchObject({
    reached: "Done",
    check: "not-needed",
    wrapup: "green",
    ci: "green",
  });
});
