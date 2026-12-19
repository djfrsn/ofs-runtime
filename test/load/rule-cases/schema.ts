/** Rule cases: JSON Schema samples, and several errors in one document. */
import {
  F,
  FOREMAN,
  IMPL,
  REVIEWER,
  NIGHTLY,
  INTAKE,
  ALERTS,
  QUALITY,
  CORE,
  STAGE_BENCH,
  STAGES,
  DELIVER,
  type Case,
} from "./support.js";

export const SCHEMA_CASES: Case[] = [
  // ----- schema samples ------------------------------------------------------
  {
    name: "schema: missing required field",
    base: "minimal",
    mutate: (f) => f.del(F, ["name"]),
    expect: [["schema/required", F]],
  },
  {
    name: "schema: unknown property",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["colour"], "blue"),
    expect: [["schema/unknown-property", REVIEWER]],
  },
  {
    name: "schema: blueprint extends next to worker/start/stages",
    base: "full",
    mutate: (f) => f.set(F, ["blueprint", "extends"], "warp/core@^1"),
    expect: [["schema/forbidden-property", F]],
  },
  {
    name: "schema: wrong type",
    base: "full",
    mutate: (f) =>
      f.set("runners/linux-small.yaml", ["instanceShape", "vcpus"], "two"),
    expect: [["schema/type", "runners/linux-small.yaml"]],
  },
  {
    name: "schema: schemaVersion must be 0.2.0",
    base: "minimal",
    mutate: (f) => f.set(F, ["schemaVersion"], "0.1"),
    expect: [["schema/const", F]],
  },
  {
    name: "schema: workerRole not in enum",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["workerRole"], "boss"),
    expect: [["schema/enum", REVIEWER]],
  },
  {
    name: "schema: commit SHA not 40 hex characters",
    base: "full",
    mutate: (f) =>
      f.set(
        "benchmarks/core/tasks/second.yaml",
        ["startingRepoRefs", 0],
        "github.com:fixture-org/web@abc123",
      ),
    expect: [["schema/pattern", "benchmarks/core/tasks/second.yaml"]],
  },
  {
    name: "schema: structured repo ref with a short SHA",
    base: "full",
    mutate: (f) =>
      f.set(
        "benchmarks/core/tasks/first.yaml",
        ["startingRepoRefs", 0, "ref"],
        "abc",
      ),
    expect: [["schema/pattern", "benchmarks/core/tasks/first.yaml"]],
  },
  {
    name: "schema: shared worker reference malformed",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["extends"], "other/thing@1"),
    expect: [["schema/pattern", REVIEWER]],
  },
  {
    name: "schema: empty string",
    base: "minimal",
    mutate: (f) => f.set(F, ["name"], ""),
    expect: [["schema/min-length", F]],
  },
  {
    name: "schema: blank string",
    base: "minimal",
    mutate: (f) => f.set(F, ["name"], "   "),
    expect: [["schema/pattern", F]],
  },
  {
    name: "schema: automation without triggers",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["triggers"], []),
    expect: [["schema/min-items", NIGHTLY]],
  },
  {
    name: "schema: duplicate factory secrets",
    base: "full",
    mutate: (f) => f.set(F, ["secrets"], ["A", "A"]),
    expect: [["schema/unique-items", F]],
  },
  {
    name: "schema: suite lists a task twice",
    base: "full",
    mutate: (f) => f.set(CORE, ["tasks"], ["first", "second", "first"]),
    expect: [["schema/unique-items", CORE]],
  },
  {
    name: "schema: empty nested stages",
    base: "full",
    mutate: (f) => f.set(F, [...DELIVER, "stages"], {}),
    expect: [["schema/min-properties", F]],
  },
  {
    name: "schema: samplingRate below 0",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["samplingRate"], -1),
    expect: [["schema/minimum", QUALITY]],
  },
  {
    name: "schema: samplingRate above 100",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["samplingRate"], 101),
    expect: [["schema/maximum", QUALITY]],
  },
  {
    name: "schema: scorer with two targets",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["stages"], ["check"]),
    expect: [["schema/one-of", QUALITY]],
  },
  {
    name: "schema: suite without a target",
    base: "full",
    mutate: (f) => f.del(STAGE_BENCH, ["stage"]),
    expect: [["schema/one-of", STAGE_BENCH]],
  },
  {
    name: "schema: leaf stage with a nested scope",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...STAGES, "wrapup", "start"], { to: "x" })
        .set(F, [...STAGES, "wrapup", "stages"], {
          x: { worker: "foreman", prompt: "p", to: "end" },
        }),
    expect: [["schema/one-of", F]],
  },
  {
    name: "schema: edge list entry without when",
    base: "full",
    mutate: (f) => f.del(F, [...STAGES, "triage", "to", 0, "when"]),
    expect: [["schema/required", F]],
  },
  {
    name: "schema: workerDefaults without model or harness",
    base: "minimal",
    mutate: (f) => f.del(F, ["workerDefaults", "model"]),
    expect: [["schema/one-of", F]],
  },
  {
    name: "schema: empty harness override",
    base: "full",
    mutate: (f) => f.set(IMPL, ["harness"], {}),
    expect: [["schema/any-of", IMPL]],
  },
  {
    name: "schema: model and harness together",
    base: "full",
    mutate: (f) => f.set(FOREMAN, ["harness"], { model: "x" }),
    expect: [["schema/not", FOREMAN]],
  },
  {
    name: "schema: stage-targeted automation with overrides",
    base: "full",
    mutate: (f) => f.set(INTAKE, ["model"], "x"),
    expect: [["schema/not", INTAKE]],
  },
  {
    name: "schema: non-schedule trigger with schedule",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["triggers", 2, "schedule"], { cron: "@daily" }),
    expect: [["schema/not", NIGHTLY]],
  },
  {
    name: "schema: schedule trigger without schedule",
    base: "full",
    mutate: (f) => f.del(NIGHTLY, ["triggers", 0, "schedule"]),
    expect: [["schema/required", NIGHTLY]],
  },
  {
    name: "schema: signature webhook without scheme",
    base: "full",
    mutate: (f) => f.del(ALERTS, ["signatureScheme"]),
    expect: [["schema/required", ALERTS]],
  },
  {
    name: "schema: scheme without signature auth",
    base: "full",
    mutate: (f) => f.set("webhooks/simple.yaml", ["signatureScheme"], "github"),
    expect: [["schema/not", "webhooks/simple.yaml"]],
  },
  {
    name: "schema: linux runner without docker image",
    base: "full",
    mutate: (f) => f.del("runners/linux-small.yaml", ["platform", "linux"]),
    expect: [["schema/required", "runners/linux-small.yaml"]],
  },
  {
    name: "schema: macOS runner with linux settings",
    base: "full",
    mutate: (f) =>
      f.set("runners/mac-large.yaml", ["platform", "linux"], {
        dockerImage: "x",
      }),
    expect: [["schema/not", "runners/mac-large.yaml"]],
  },
  {
    name: "schema: params without extends",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["params"], { tone: "strict" }),
    expect: [["schema/dependent-required", REVIEWER]],
  },
  {
    name: "schema: reserved stage name",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "end"], {
        worker: "foreman",
        prompt: "p",
        to: "end",
      }),
    expect: [["schema/property-name", F]],
  },
  {
    name: "schema: stage name with a slash",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "a/b"], {
        worker: "foreman",
        prompt: "p",
        to: "end",
      }),
    expect: [["schema/property-name", F]],
  },
  {
    name: "schema: allowDeferred without repository",
    base: "full",
    mutate: (f) =>
      f.set(F, ["workerDefaults", "hooks", 0, "allowDeferred"], true),
    expect: [["schema/required", F]],
  },

  // ----- several errors in one document: none may hide another ----------------
  {
    name: "schema: two targets and an unknown key",
    base: "full",
    mutate: (f) =>
      f.set(QUALITY, ["stages"], ["check"]).set(QUALITY, ["colour"], "red"),
    expect: [
      ["schema/one-of", QUALITY],
      ["schema/unknown-property", QUALITY],
    ],
  },
  {
    name: "schema: empty-ish harness with an unknown key",
    base: "full",
    mutate: (f) => f.set(IMPL, ["harness"], { colour: 1 }),
    expect: [
      ["schema/any-of", IMPL],
      ["schema/unknown-property", IMPL],
    ],
  },
  {
    name: "schema: leaf with nested scope and a gate missing outputs",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...STAGES, "wrapup", "start"], { to: "x" })
        .set(F, [...STAGES, "wrapup", "stages"], {
          x: { worker: "foreman", prompt: "p", to: "end" },
        })
        .set(F, [...STAGES, "wrapup", "gates"], { g: { prompt: "p" } }),
    expect: [
      ["schema/one-of", F],
      ["schema/required", F],
    ],
  },
  {
    name: "schema: bad prompt object and bad edge in one stage",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...STAGES, "hotfix", "prompt"], { file: 3 })
        .set(F, [...STAGES, "hotfix", "to"], [{ stage: "end" }]),
    expect: [
      ["schema/type", F],
      ["schema/required", F],
    ],
  },
];
