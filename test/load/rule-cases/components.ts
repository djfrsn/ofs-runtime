/** Rule cases: Hooks (§4) and shared components (§4.1). */
import {
  WORKER_X,
  shared,
  importing,
  extendsWorker,
  cachedThenGone,
  F,
  IMPL,
  REVIEWER,
  ROOT,
  STAGES,
  type Case,
} from "./support.js";
import { pathToFileURL } from "node:url";

export const COMPONENT_CASES: Case[] = [
  // ----- §4 hooks ------------------------------------------------------------
  {
    name: "hooks: repository path with ..",
    base: "full",
    mutate: (f) => f.set(F, ["hooks", 0, "path"], "hooks/../../etc"),
    expect: [["hooks/invalid-repository-path", F]],
  },
  {
    name: "hooks: repository path absolute",
    base: "full",
    mutate: (f) => f.set(IMPL, ["hooks", 0, "path"], "/abs/hooks"),
    expect: [["hooks/invalid-repository-path", IMPL]],
  },
  {
    name: "hooks: repository path with backslashes",
    base: "full",
    mutate: (f) => f.set(IMPL, ["hooks", 0, "path"], "a\\b"),
    expect: [["hooks/invalid-repository-path", IMPL]],
  },
  {
    name: "hooks: path without repository is relative",
    base: "full",
    mutate: (f) =>
      f.set(F, ["workerDefaults", "hooks", 0, "path"], "hooks/default"),
    expect: [["hooks/path-not-absolute", F]],
  },
  {
    name: "hooks: unknown repository",
    base: "full",
    mutate: (f) => f.set(IMPL, ["hooks", 0, "repository", "name"], "missing"),
    expect: [["hooks/unknown-repository", IMPL]],
  },
  {
    name: "hooks: ambiguous repository",
    base: "full",
    mutate: (f) =>
      f
        .del(F, ["hooks", 0, "repository", "codeForge"])
        .set(F, ["hooks", 0, "repository", "name"], "web"),
    expect: [["hooks/ambiguous-repository", F]],
  },

  // ----- §4.1 shared components ----------------------------------------------
  // No source configured (the fixture's sources are removed so nothing is fetched).
  {
    name: "extends on a worker is unresolved",
    base: "full",
    mutate: (f) =>
      f
        .del(F, ["x-ofs", "sources"])
        .set(REVIEWER, ["extends"], "warp/core/reviewer@^1"),
    expect: [["extends/unresolved", REVIEWER]],
  },
  {
    name: "extends on the blueprint root is unresolved",
    base: "full",
    mutate: (f) =>
      f
        .del(F, ["x-ofs", "sources"])
        .set(F, ["blueprint"], { extends: "warp/core@^1" }),
    expect: [["extends/unresolved", F]],
  },
  {
    name: "extends on a stage is unresolved",
    base: "full",
    mutate: (f) =>
      f.del(F, ["x-ofs", "sources"]).set(F, [...STAGES, "hotfix"], {
        extends: "warp/core@1.0.0",
        to: "end",
      }),
    expect: [["extends/unresolved", F]],
  },
  {
    name: "shared worker staffed directly is unresolved",
    base: "full",
    mutate: (f) =>
      f
        .del(F, ["x-ofs", "sources"])
        .set(F, [...STAGES, "hotfix", "worker"], "warp/core/task-worker@^1"),
    expect: [["extends/unresolved", F]],
  },

  // Resolution through sources (M2). Each case uses the test registry in test/helpers/registry.ts.
  {
    name: "shared components resolve from a path source",
    base: "minimal",
    mutate: (f) =>
      shared(f, importing("warp/loop@^2"), {
        x: extendsWorker("warp/crew/maker@^1"),
      }),
    expect: [],
  },
  {
    name: "a path source that does not exist",
    base: "minimal",
    mutate: (f) =>
      f
        .set(F, ["x-ofs"], { sources: [{ path: "../nowhere" }] })
        .write(WORKER_X, extendsWorker("warp/crew/maker@^1")),
    expect: [["extends/source-unavailable", WORKER_X]],
  },
  {
    name: "a git source that cannot be fetched and has no cache",
    base: "minimal",
    mutate: (f) =>
      f
        .set(F, ["x-ofs"], {
          sources: [{ git: pathToFileURL(f.path("../no-repo")).href }],
        })
        .write(WORKER_X, extendsWorker("warp/crew/maker@^1")),
    options: (f) => ({ cacheDir: f.path("../cache") }),
    expect: [["extends/source-unavailable", WORKER_X]],
  },
  {
    name: "a git source offline without a cache",
    base: "minimal",
    mutate: (f) =>
      f
        .set(F, ["x-ofs"], { sources: [{ git: "example/components" }] })
        .write(WORKER_X, extendsWorker("warp/crew/maker@^1")),
    options: (f) => ({ cacheDir: f.path("../cache"), offline: true }),
    expect: [["extends/source-unavailable", WORKER_X]],
  },
  {
    name: "a failed refresh falls back to the cache (warning)",
    base: "minimal",
    mutate: cachedThenGone,
    options: (f) => ({ cacheDir: f.path("../cache"), refresh: true }),
    expect: [["extends/source-refresh-failed", ROOT]],
    warningsOnly: true,
  },
  {
    name: "a configured source that lacks the component",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, { x: extendsWorker("warp/crew/painter@^1") }),
    expect: [["extends/unresolved", WORKER_X]],
  },
  {
    name: "a symlinked component directory is not followed",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, { x: extendsWorker("warp/crew/maker@^1") }).symlink(
        "maker",
        "../registry/workers/crew/maker@3",
        "dir",
      ),
    expect: [["extends/invalid-component", WORKER_X]],
  },
  {
    name: "an invalid version selector",
    base: "minimal",
    mutate: (f) => shared(f, importing("warp/loop@not-a-version")),
    expect: [["extends/invalid-selector", F]],
  },
  {
    name: "no version matches the selector",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, { x: extendsWorker("warp/crew/maker@^7") }),
    expect: [["extends/no-matching-version", WORKER_X]],
  },
  {
    name: "a component with a malformed prompt",
    base: "minimal",
    mutate: (f) => shared(f, importing("warp/broken@^1")),
    expect: [["extends/invalid-component", F]],
  },
  {
    name: "a component without a version",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, { x: extendsWorker("warp/crew/maker@^1") }).write(
        "../registry/workers/crew/maker/agent.md",
        "---\ndescription: no version\n---\nBody.\n",
      ),
    expect: [["extends/invalid-component", WORKER_X]],
  },
  {
    name: "a maintenance line with the wrong major",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, { x: extendsWorker("warp/crew/maker@^1") }).write(
        "../registry/workers/crew/maker@2/agent.md",
        "---\nversion: 1.5.0\n---\nBody.\n",
      ),
    expect: [["extends/invalid-component", WORKER_X]],
  },
  {
    name: "one shared worker in two versions",
    base: "minimal",
    mutate: (f) =>
      shared(f, {
        worker: "foreman",
        start: { to: "a" },
        stages: {
          a: { worker: "warp/crew/maker@^1", prompt: "A.", to: "b" },
          b: { worker: "warp/crew/maker@0.9.0", prompt: "B.", to: "end" },
        },
      }),
    expect: [["extends/version-conflict", F]],
  },
  {
    name: "a cyclic extends chain",
    base: "minimal",
    mutate: (f) => shared(f, importing("warp/cyc-a@^1")),
    expect: [["extends/cycle", F]],
  },
  {
    name: "an imported stage collides with a local stage",
    base: "minimal",
    mutate: (f) =>
      shared(f, {
        worker: "foreman",
        start: { to: "work" },
        stages: {
          work: { extends: "warp/loop@^2", to: "plan" },
          plan: { worker: "foreman", prompt: "Local plan.", to: "end" },
        },
      }),
    expect: [["extends/name-collision", F]],
  },
  {
    name: "two imports supply the same stage names",
    base: "minimal",
    mutate: (f) =>
      shared(f, {
        worker: "foreman",
        start: { to: "one" },
        stages: {
          one: { extends: "warp/loop@^2", to: "two" },
          two: { extends: "warp/loop@^2", to: "end" },
        },
      }),
    expect: [["extends/name-collision", F]],
  },
  {
    name: "params: unknown parameter of an imported stage",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { params: { plan: { colour: "blue" } } }),
      ),
    expect: [["extends/unknown-parameter", F]],
  },
  {
    name: "params: unknown parameter of a shared worker",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, {
        x: extendsWorker("warp/crew/maker@^1", "params:\n  colour: blue\n"),
      }),
    expect: [["extends/unknown-parameter", WORKER_X]],
  },
  {
    name: "a body for a shared worker without additional_instructions",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, {
        x: `${extendsWorker("warp/crew/helper@^1")}Extra text.\n`,
      }),
    expect: [["extends/unknown-parameter", WORKER_X]],
  },
  {
    name: "params: unsupported choice value",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", {
          params: { plan: { depth: "bottomless" } },
        }),
      ),
    expect: [["extends/unsupported-value", F]],
  },
  {
    name: "params: text for a choice",
    base: "minimal",
    mutate: (f) =>
      shared(f, undefined, {
        x: extendsWorker(
          "warp/crew/maker@^1",
          "params:\n  style:\n    text: anything\n",
        ),
      }),
    expect: [["extends/unsupported-value", WORKER_X]],
  },
  {
    name: "params: unknown stage",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { params: { deploy: { focus: "x" } } }),
      ),
    expect: [["extends/unknown-stage", F]],
  },
  {
    name: "staffing: unknown stage",
    base: "minimal",
    mutate: (f) =>
      shared(f, importing("warp/loop@^2", { staffing: { deploy: "foreman" } })),
    expect: [["extends/unknown-stage", F]],
  },
  {
    name: "gateOverrides: unknown stage",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { gateOverrides: { deploy: { g: null } } }),
      ),
    expect: [["extends/unknown-stage", F]],
  },
  {
    name: "gateOverrides: removing a gate the stage does not have",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", {
          gateOverrides: { plan: { approve: null } },
        }),
      ),
    expect: [["extends/unknown-gate", F]],
  },
  {
    name: "gateOverrides: adding a gate without outputs",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", {
          gateOverrides: { plan: { scope: { prompt: "Right scope?" } } },
        }),
      ),
    expect: [["extends/invalid-gate-override", F]],
  },
  {
    name: "workers: the import does not use that shared worker",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { workers: { "warp/crew/helper": "x" } }),
        { x: extendsWorker("warp/crew/helper@^1") },
      ),
    expect: [["extends/unknown-worker", F]],
  },
  {
    name: "workers: the local worker does not exist",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { workers: { "warp/crew/maker": "ghost" } }),
      ),
    expect: [["extends/unknown-worker", F]],
  },
  {
    name: "workers: the local worker does not extend that component",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { workers: { "warp/crew/maker": "x" } }),
        { x: extendsWorker("warp/crew/helper@^1") },
      ),
    expect: [["extends/replacement-mismatch", F]],
  },
  {
    name: "workers: the local worker does not accept the selected version",
    base: "minimal",
    mutate: (f) =>
      shared(
        f,
        importing("warp/loop@^2", { workers: { "warp/crew/maker": "x" } }),
        { x: extendsWorker("warp/crew/maker@^0.9") },
      ),
    expect: [["extends/replacement-version", F]],
  },
  {
    name: "the expanded graph is checked: a shared foreman at the root next to a local foreman",
    base: "minimal",
    mutate: (f) => shared(f, { extends: "warp/loop@^2" }),
    expect: [["workers/multiple-foremen", ROOT]],
  },
];
