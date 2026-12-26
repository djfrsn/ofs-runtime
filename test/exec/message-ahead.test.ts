// @module-tag data
/**
 * Which workers may still have a turn from where a task is (`src/exec/message-ahead.ts`), which is
 * what tells a person that nobody will read a message.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import { BlueprintIndex } from "../../src/exec/graph.js";
import { workersAhead } from "../../src/exec/message-ahead.js";
import type { Frame, Phase } from "../../src/exec/position.js";
import { makeFactory } from "./helpers.js";

/** plan -> build { code -> test -> code | end } -> review -> build | ship -> end; ship reworks at fix. */
const graph = BlueprintIndex.of(
  makeFactory({
    name: "ahead",
    root: join("checkouts", "ahead"),
    workers: Object.fromEntries(
      ["foreman", "planner", "lead", "coder", "tester", "critic", "shipper"]
        .concat("fixer", "clerk")
        .map((name) => [name, {}]),
    ),
    blueprint: {
      worker: "foreman",
      start: "plan",
      stages: {
        plan: { worker: "planner", to: "build" },
        build: {
          worker: "lead",
          to: "review",
          scope: {
            start: "code",
            stages: {
              code: { worker: "coder", to: "test" },
              test: { worker: "tester", to: [{ to: "code" }, { to: "end" }] },
            },
          },
        },
        review: { worker: "critic", to: [{ to: "build" }, { to: "ship" }] },
        ship: {
          worker: "shipper",
          to: "tell",
          x: { deliver: { rework: "fix" } },
        },
        fix: { worker: "fixer", to: "ship" },
        tell: { worker: "clerk", to: "end", x: { run: { command: "true" } } },
      },
    },
  }),
);

const frame = (scope: string, worker: string): Frame => ({
  scope,
  worker,
  runId: "t/root",
  results: {},
  gateAnswers: {},
});
const ROOT = frame("root", "foreman");

const ahead = (phase: Phase, ...inner: Frame[]) =>
  [...workersAhead(graph, { stack: [ROOT, ...inner], phase })].toSorted();

const checks = (stage: string): Phase => ({
  kind: "checks",
  stage,
  visit: 1,
  attempt: 1,
  requested: [],
  index: 0,
  outputs: {},
});
const gates = (stage: string): Phase => ({
  kind: "gates",
  stage,
  visit: 1,
  attempt: 1,
  index: 0,
  skip: [],
});

const BUILD_ON = ["coder", "critic", "fixer", "foreman", "lead", "shipper"];

it("a worker whose stage is over and is on no way back has none; one a loop leads back to has", () => {
  expect(ahead(checks("plan"))).toEqual(
    [...BUILD_ON, "planner", "tester"].toSorted(),
  );
  // Out of the nested scope and back into it by the review.
  expect(ahead(gates("test"), frame("build", "lead"))).toEqual(
    [...BUILD_ON, "tester"].toSorted(),
  );
  expect(ahead({ kind: "edges", from: "review", attempt: 1 })).not.toContain(
    "planner",
  );
});

it("a delivery leads to the stage of its rework, and a command stage gives its worker no turn", () => {
  expect(ahead(checks("ship"))).toEqual(["fixer", "foreman", "shipper"]);
  expect(ahead({ kind: "command", stage: "tell", visit: 1 })).toEqual([
    "foreman",
  ]);
});

it("the stage's own worker has one while its work is not accepted, and before the first stage every worker has", () => {
  expect(ahead(gates("ship"))).toContain("shipper");
  expect(ahead(gates("plan"))).not.toContain("planner");
  expect(ahead({ kind: "edges", attempt: 1 })).toContain("planner");
  expect(ahead({ kind: "done" })).toEqual([]);
});
