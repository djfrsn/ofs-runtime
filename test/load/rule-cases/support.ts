/** Constants, factory helpers and the case type of the rule cases (`rules.test.ts`). */
import { GitSource } from "../../../src/resolve/sources/index.js";
import { writeTestRegistry, commitAll } from "../../helpers/registry.js";
import type { Code } from "../../../src/load/codes.js";
import type { ValidateOptions } from "../../../src/load/index.js";
import type { JsonObject } from "../../../src/model/types.js";
import type { Base, Fixture } from "../../helpers/fixture.js";
import { pathToFileURL } from "node:url";

export const WORKER_X = "workers/x/worker.md";

/** The minimal factory with the test registry at `../registry` as its only source. */
export function shared(
  f: Fixture,
  blueprint?: unknown,
  workers: Record<string, string> = {},
): Fixture {
  writeTestRegistry(f.path("../registry"));
  f.set(F, ["x-ofs"], { sources: [{ path: "../registry" }] });
  if (blueprint !== undefined) f.set(F, ["blueprint"], blueprint);
  for (const [name, text] of Object.entries(workers))
    f.write(`workers/${name}/worker.md`, text);
  return f;
}

/** foreman -> work (an import of `ref` with `wrapper` customisations) -> end. */
export function importing(ref: string, wrapper: JsonObject = {}): JsonObject {
  return {
    worker: "foreman",
    start: { to: "work" },
    stages: { work: { extends: ref, ...wrapper, to: "end" } },
  };
}

export const extendsWorker = (ref: string, rest = ""): string =>
  `---\nextends: ${ref}\n${rest}---\n`;

/** A git repository holding the test registry, fetched once into `../cache` and then removed. */
export function cachedThenGone(f: Fixture): void {
  const repo = f.path("../git-registry");
  writeTestRegistry(repo);
  commitAll(repo, "registry", true);
  const url = pathToFileURL(repo).href;
  new GitSource(
    { git: url, ref: "main" },
    { cacheDir: f.path("../cache") },
  ).listVersions("worker", "crew/maker");
  f.remove("../git-registry");
  f.set(F, ["x-ofs"], { sources: [{ git: url, ref: "main" }] });
  f.write(WORKER_X, extendsWorker("warp/crew/maker@^1"));
}

export const F = "factory.yaml";
export const FOREMAN = "workers/foreman/worker.md";
export const IMPL = "workers/implementer/worker.md";
export const REVIEWER = "workers/reviewer/worker.md";
export const NIGHTLY = "automations/nightly/automation.md";
export const INTAKE = "automations/intake/automation.md";
export const ALERTS = "webhooks/alerts.yaml";
export const QUALITY = "scorers/code-quality/scorer.md";
export const DEPTH = "scorers/review-depth/scorer.md";
export const CORE = "benchmarks/core/suite.yaml";
export const STAGE_BENCH = "benchmarks/stage-bench/suite.yaml";
export const ROOT = ".";

export const STAGES = ["blueprint", "stages"];
export const DELIVER = [...STAGES, "deliver"];
export const CODE = [...DELIVER, "stages", "code"];
export const CHECK = [...DELIVER, "stages", "check"];

/** A role on every worker of the `full` fixture, so `roles/partial` does not fire (docs/review.md). */
export function allRoles(f: Fixture): Fixture {
  return f
    .set(FOREMAN, ["x-role"], "foreman")
    .set(IMPL, ["x-role"], "implementer")
    .set(REVIEWER, ["x-role"], "reviewer");
}

type Expected = [Code, string];

export interface Case {
  name: string;
  base: Base;
  mutate?: (f: Fixture) => void;
  /** Exact set of diagnostics as [code, file]; `.` for diagnostics without a file. */
  expect: Expected[];
  /** The factory is still valid: every expected diagnostic is a warning. */
  warningsOnly?: boolean;
  skip?: boolean;
  /** Options for `validateFactory` (component sources, cache, refresh, offline). */
  options?: (f: Fixture) => ValidateOptions;
}

export const isRoot = process.getuid?.() === 0;
