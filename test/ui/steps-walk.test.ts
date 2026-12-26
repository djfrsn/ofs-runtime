/**
 * The stages ahead of a task when nothing goes wrong (`steps-walk.ts`): read from this
 * repository's own factory, from every example, and from small blueprints that each hold one of
 * the cases of docs/ui/task.md, "The steps ahead".
 */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { BlueprintIndex } from "../../src/exec/graph.js";
import type { Phase } from "../../src/exec/position.js";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory, Json } from "../../src/model/types.js";
import { stepsAhead } from "../../src/ui/server/api/steps-walk.js";
import { makeFactory, type FactorySpec } from "../exec/helpers.js";
import { present } from "../runtime/helpers.js";

const ROOT = resolve(import.meta.dirname, "../..");

/** What a test says of a task: the stages it started, and what its log holds of them. */
interface Said {
  /** The phase; by default the last of `started` has a turn. */
  phase?: Phase;
  outputs?: Record<string, Json>;
  /** The answers of gates: `stage/gate` and the choice. */
  gates?: Record<string, string>;
}

const turn = (stage: string): Phase => ({
  kind: "turn",
  stage,
  visit: 1,
  attempt: 1,
  requested: [],
});
const leaving = (from?: string): Phase => ({
  kind: "edges",
  attempt: 1,
  ...(from !== undefined && { from }),
});

/** The steps as `scope/stage`, and how the list ends. */
function ahead(factory: EffectiveFactory, started: string[], said: Said = {}) {
  const graph = new BlueprintIndex(present(factory.blueprint, "the blueprint"));
  const last = started.at(-1);
  const gates = new Map<string, Map<string, string>>();
  for (const [key, choice] of Object.entries(said.gates ?? {})) {
    const [stage = "", gate = ""] = key.split("/");
    gates.set(stage, new Map([[gate, choice]]));
  }
  const { steps, ends } = stepsAhead({
    graph,
    facts: {
      outputs: Object.fromEntries(
        Object.entries(said.outputs ?? {}).map(([stage, outputs]) => [
          stage,
          { visit: 1, outputs },
        ]),
      ),
      gates,
      sameWork: () => undefined,
    },
    phase: said.phase ?? (last === undefined ? leaving() : turn(last)),
    scopes: ["root", ...(last === undefined ? [] : graph.pathTo(last))].slice(
      0,
      last === undefined ? 1 : -1,
    ),
    started,
  });
  return {
    steps: steps.map(({ stage, within = [] }) => [...within, stage].join("/")),
    ends,
  };
}

const end = { kind: "end" };
const choice = (after: string, ...between: string[]) => ({
  kind: "choice",
  after,
  between,
});

/** A factory of `stages`, whose first is where it starts. */
function small(
  stages: FactorySpec["blueprint"]["stages"],
  start = Object.keys(stages)[0] ?? "end",
): EffectiveFactory {
  return makeFactory({
    name: "small",
    root: "small",
    workers: { foreman: { role: "foreman" } },
    blueprint: { worker: "foreman", start, stages },
  });
}

const worker = "foreman";
const when = (output: string, equals: Json, of?: string) => ({
  when: { output, equals, ...(of !== undefined && { of }) },
});

const examples = readdirSync(join(ROOT, "examples"))
  .flatMap((name) => [`examples/${name}`, `examples/${name}/factory`])
  .filter((folder) => existsSync(join(ROOT, folder, "factory.yaml")));

async function load(folder: string): Promise<EffectiveFactory> {
  const { effective } = await validateFactory(join(ROOT, folder));
  return present(effective, `the factory of ${folder}`);
}

describe("the steps ahead in this repository's factory", () => {
  let own: EffectiveFactory;
  beforeAll(async () => {
    own = await load("factory");
  });
  const way = ["implement", "review", "pages_changed", "deliver"];

  it("are the ones up to the first choice only the run settles", () => {
    expect(ahead(own, ["implement"])).toEqual({
      steps: ["review", "pages_changed"],
      ends: choice("pages_changed", "walkthrough", "deliver"),
    });
  });

  it("go further once the log holds what a condition reads", () => {
    const outputs = { pages_changed: { pages: "none" } };
    const phase = leaving("pages_changed");
    expect(ahead(own, way.slice(0, 3), { phase, outputs })).toMatchObject({
      steps: ["deliver", "ship_facts", "ship", "land"],
    });
  });

  it("go to the end of the task from the delivery, past the ways of a rework, a conflict and a failed landing", () => {
    expect(ahead(own, way)).toEqual({
      steps: ["ship_facts", "ship", "land"],
      ends: end,
    });
    expect(ahead(own, [...way, "ship_facts", "ship"])).toEqual({
      steps: ["land"],
      ends: end,
    });
  });
});

describe("the steps ahead in every example", () => {
  /** From the start of the task; every factory in `examples/` is here. */
  const FROM_START = {
    "examples/bench/factory": ["implement", end],
    "examples/branch-factory": ["implement review land", end],
    "examples/claim-factory": ["implement report", end],
    "examples/command-factory": [
      "implement measure",
      choice("measure", "report", "review"),
    ],
    "examples/deliver-factory": ["implement review deliver", end],
    // The deploy stages are ahead of no task: only the automation starts one there.
    "examples/deploy-factory": ["implement report", end],
    "examples/document-factory": ["design implement", end],
    "examples/extends-factory": [
      "intake change/outline change/draft change/critique report",
      end,
    ],
    "examples/guarantees/factory": ["implement guarantees report", end],
    // A conflict is a detour; whether anything was left to pick is the run's to say.
    "examples/pick-factory": ["pick", choice("pick", "check", "end")],
    "examples/poll-factory": ["implement report", end],
    "examples/post-review-factory": ["implement deliver review publish", end],
    "examples/proof-factory": ["plan implement", end],
    // The stage `propose` is ahead of no task: only `ofs improve` starts one there.
    "examples/propose-factory": ["implement", end],
    "examples/release-please-factory": [
      "tested",
      choice("tested", "release", "end"),
    ],
    "examples/review-factory": ["implement review", end],
    "examples/review-loop-factory": [
      "implement deliver wait_for_review",
      choice("wait_for_review", "plan_fix", "end"),
    ],
    // Whether a request is a change or a question is the foreman's to say.
    "examples/sample-factory": [
      "",
      { kind: "choice", between: ["plan", "answer"] },
    ],
    "examples/wait-factory": ["implement wait_for_build report", end],
  } satisfies Record<string, [steps: string, ends: object]>;

  it("are said here for all of them", () => {
    expect(Object.keys(FROM_START).toSorted()).toEqual(examples.toSorted());
  });

  it.each(Object.entries(FROM_START))(
    "%s: %s",
    async (folder, [steps, ends]) => {
      const answer = ahead(await load(folder), []);
      expect(answer).toEqual({ steps: steps.split(" ").filter(Boolean), ends });
    },
  );

  it("sample: go into a nested scope and out of it once the plan is made", async () => {
    expect(ahead(await load("examples/sample-factory"), ["plan"])).toEqual({
      steps: ["build/implement", "build/review", "report"],
      ends: end,
    });
  });
});

describe("the steps ahead of a small blueprint", () => {
  const reviewed = small({
    implement: { worker, to: "review" },
    review: {
      worker,
      x: { review: true },
      to: [
        { to: "implement", x: when("verdict", "changes_requested") },
        { to: "report", x: when("verdict", "approved") },
      ],
    },
    report: { worker, to: "end" },
  });

  it("take a review to approve, also in the round after one that did not", () => {
    expect(ahead(reviewed, ["implement"])).toEqual({
      steps: ["review", "report"],
      ends: end,
    });
    const again = ["implement", "review", "implement"];
    const outputs = { review: { verdict: "changes_requested" } };
    expect(ahead(reviewed, again, { outputs }).steps).toEqual([
      "review",
      "report",
    ]);
  });

  it("follow a rework that is under way, since the review has been given", () => {
    const said = {
      phase: leaving("review"),
      outputs: { review: { verdict: "changes_requested" } },
    };
    expect(ahead(reviewed, ["implement", "review"], said).steps).toEqual([
      "implement",
      "review",
      "report",
    ]);
  });

  it("begin with the stage that is about to be entered, inside its scopes", () => {
    const nested = small({
      build: {
        worker,
        scope: {
          start: "draft",
          stages: {
            draft: { worker, to: "check" },
            check: { worker, to: "end" },
          },
        },
        to: "report",
      },
      report: { worker, to: "end" },
    });
    const enter: Phase = { kind: "enter", stage: "build" };
    expect(ahead(nested, [], { phase: enter }).steps).toEqual([
      "build/draft",
      "build/check",
      "report",
    ]);
    expect(
      ahead(nested, [], { phase: { ...enter, path: ["check"] } }).steps,
    ).toEqual(["build/check", "report"]);
  });

  it("end before a choice nothing settles, and name its ways", () => {
    const open = small({
      implement: { worker, to: "sort" },
      sort: {
        worker,
        to: [
          { to: "small_change", x: when("size", "small") },
          { to: "large_change", when: "Any other." },
        ],
      },
      small_change: { worker, to: "end" },
      large_change: { worker, to: "end" },
    });
    expect(ahead(open, ["implement"])).toEqual({
      steps: ["sort"],
      ends: choice("sort", "small_change", "large_change"),
    });
    // Once the stage has said it, the log settles it.
    const said = {
      phase: leaving("sort"),
      outputs: { sort: { size: "small" } },
    };
    expect(ahead(open, ["implement", "sort"], said)).toEqual({
      steps: ["small_change"],
      ends: end,
    });
  });
});

describe("the steps ahead where something may go wrong", () => {
  it("leave out a detour that only comes back, and a way back to work that was done", () => {
    const factory = small({
      implement: { worker, to: "test" },
      test: {
        worker,
        to: [
          { to: "implement", x: when("exit", 1) },
          { to: "wait", x: when("exit", 2) },
          { to: "report" },
        ],
      },
      wait: { worker, to: "test" },
      report: { worker, to: "end" },
    });
    expect(ahead(factory, ["implement"])).toEqual({
      steps: ["test", "report"],
      ends: end,
    });
  });

  it("do not take giving up for the way on after a repair", () => {
    const factory = small({
      implement: { worker, to: "test" },
      test: {
        worker,
        to: [
          { to: "repair", x: when("exit", 1) },
          { to: "report", x: when("exit", 0) },
        ],
      },
      repair: {
        worker,
        to: [
          { to: "test", x: when("mended", true) },
          { to: "give_up", x: when("mended", false) },
        ],
      },
      give_up: { worker, to: "end" },
      report: { worker, to: "end" },
    });
    expect(ahead(factory, ["implement", "test", "repair"])).toEqual({
      steps: [],
      ends: choice("repair", "test", "give_up"),
    });
  });

  it("leave out the answer of a gate that cancels, and take one that was given", () => {
    const factory = small({
      plan: {
        worker,
        to: "implement",
      },
      implement: {
        worker,
        gates: {
          ship: {
            prompt: "Ship?",
            outputs: "ship, park or stop",
            x: { answers: ["ship", "park", "stop"], cancel: ["stop"] },
          },
        },
        to: [
          { to: "stopped", x: { when: { gate: "ship", equals: "stop" } } },
          { to: "report" },
        ],
      },
      stopped: { worker, to: "end" },
      report: { worker, to: "end" },
    });
    expect(ahead(factory, ["plan"]).steps).toEqual(["implement", "report"]);
    const said = {
      phase: leaving("implement"),
      gates: { "implement/ship": "stop" },
    };
    expect(ahead(factory, ["plan", "implement"], said).steps).toEqual([
      "stopped",
    ]);
  });

  it("stop where the way goes round, and at a limit a person decides", () => {
    const round = small({
      one: { worker, to: "two" },
      two: { worker, to: "one" },
    });
    expect(ahead(round, [])).toEqual({
      steps: ["one", "two"],
      ends: choice("two", "one"),
    });
    const limit: Phase = {
      kind: "wait",
      gateId: "g-1",
      stage: "one",
      gate: "visit-limit",
      visit: 3,
      mode: "limit",
      attempt: 1,
      index: 0,
      requested: [],
      skip: [],
      limit: { from: "two", to: "one", visit: 3, maxVisits: 2, options: [] },
    };
    expect(ahead(round, ["one", "two"], { phase: limit })).toEqual({
      steps: [],
      ends: { kind: "person" },
    });
  });

  it("are none once the task is done", () => {
    const phase: Phase = { kind: "done" };
    const one = small({ implement: { worker, to: "end" } });
    expect(ahead(one, ["implement"], { phase })).toEqual({
      steps: [],
      ends: end,
    });
  });
});
