/**
 * The M1 eval: one invalid case per rule with the exact diagnostics it must produce
 * (code and file, nothing else), plus valid cases proving rules do not fire wrongly.
 */
import { chmodSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CODES, type Code } from "../../src/load/codes.js";
import { type ValidateOptions, validateFactory } from "../../src/load/index.js";
import { GitSource } from "../../src/resolve/sources/index.js";
import { checkEffective } from "../../src/resolve/check.js";
import type { EffectiveFactory, Stage } from "../../src/model/types.js";
import { type Base, Fixture } from "../helpers/fixture.js";
import { commitAll, writeTestRegistry } from "../helpers/registry.js";

const WORKER_X = "workers/x/worker.md";

/** The minimal factory with the test registry at `../registry` as its only source. */
function shared(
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
function importing(
  ref: string,
  wrapper: Record<string, unknown> = {},
): unknown {
  return {
    worker: "foreman",
    start: { to: "work" },
    stages: { work: { extends: ref, ...wrapper, to: "end" } },
  };
}

const extendsWorker = (ref: string, rest = ""): string =>
  `---\nextends: ${ref}\n${rest}---\n`;

/** A git repository holding the test registry, fetched once into `../cache` and then removed. */
function cachedThenGone(f: Fixture): void {
  const repo = f.path("../git-registry");
  writeTestRegistry(repo);
  commitAll(repo, "registry", true);
  const url = `file://${repo}`;
  new GitSource(
    { git: url, ref: "main" },
    { cacheDir: f.path("../cache") },
  ).listVersions("worker", "crew/maker");
  f.remove("../git-registry");
  f.set(F, ["x-ofs"], { sources: [{ git: url, ref: "main" }] });
  f.write(WORKER_X, extendsWorker("warp/crew/maker@^1"));
}

const F = "factory.yaml";
const FOREMAN = "workers/foreman/worker.md";
const IMPL = "workers/implementer/worker.md";
const REVIEWER = "workers/reviewer/worker.md";
const NIGHTLY = "automations/nightly/automation.md";
const INTAKE = "automations/intake/automation.md";
const ALERTS = "webhooks/alerts.yaml";
const QUALITY = "scorers/code-quality/scorer.md";
const DEPTH = "scorers/review-depth/scorer.md";
const CORE = "benchmarks/core/suite.yaml";
const STAGE_BENCH = "benchmarks/stage-bench/suite.yaml";
const ROOT = ".";

const STAGES = ["blueprint", "stages"];
const DELIVER = [...STAGES, "deliver"];
const CODE = [...DELIVER, "stages", "code"];
const CHECK = [...DELIVER, "stages", "check"];

/** A role on every worker of the `full` fixture, so `roles/partial` does not fire (docs/review.md). */
function allRoles(f: Fixture): Fixture {
  return f
    .set(FOREMAN, ["x-role"], "foreman")
    .set(IMPL, ["x-role"], "worker")
    .set(REVIEWER, ["x-role"], "reviewer");
}

type Expected = [Code, string];

interface Case {
  name: string;
  base: Base;
  mutate?: (f: Fixture) => unknown;
  /** Exact set of diagnostics as [code, file]; `.` for diagnostics without a file. */
  expect: Expected[];
  /** The factory is still valid: every expected diagnostic is a warning. */
  warningsOnly?: boolean;
  skip?: boolean;
  /** Options for `validateFactory` (component sources, cache, refresh, offline). */
  options?: (f: Fixture) => ValidateOptions;
}

const isRoot = typeof process.getuid === "function" && process.getuid() === 0;

const cases: Case[] = [
  // ----- valid factories -----------------------------------------------------
  { name: "minimal factory is valid", base: "minimal", expect: [] },
  { name: "fully featured factory is valid", base: "full", expect: [] },
  { name: "sample factory is valid", base: "sample", expect: [] },
  {
    name: "proof settings are valid",
    base: "full",
    mutate: (f) => {
      f.set(F, [...CHECK, "x-ofs"], {
        proofPlan: { gate: "signoff", approve: ["yes"] },
      });
      f.set(F, [...CODE, "x-ofs", "evidence"], "collect");
      f.set(F, ["x-ofs", "proof"], {
        allowUnproven: true,
        mutation: true,
        setup: "npm ci",
      });
    },
    expect: [],
  },
  {
    name: "valid: empty frontmatter, CRLF line endings, BOM, unknown top-level files",
    base: "minimal",
    mutate: (f) =>
      f
        .write("workers/helper/worker.md", "---\n---\nHelp.\n")
        .write(F, "\uFEFF" + f.read(F).replace(/\n/g, "\r\n"))
        .write(FOREMAN, f.read(FOREMAN).replace(/\n/g, "\r"))
        .write("README.md", "# notes\n")
        .write("docs/anything.txt", "not part of the factory"),
    expect: [],
  },
  {
    name: "valid: spawnableBy lists an existing worker, or is empty, without a blueprint",
    base: "minimal",
    mutate: (f) =>
      f
        .write("workers/a/worker.md", "---\nspawnableBy: [foreman]\n---\nA.\n")
        .write("workers/b/worker.md", "---\nspawnableBy: []\n---\nB.\n"),
    expect: [],
  },
  {
    name: "valid: symlinks outside factory resource paths are ignored",
    base: "full",
    mutate: (f) => f.symlink("stages", "docs-link", "dir"),
    expect: [],
  },
  {
    name: "valid: Windows absolute hook path, disambiguated repositories, label exactly at passingScore",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["workerDefaults", "hooks", 0, "path"], "C:\\hooks\\default")
        .set(IMPL, ["requiredRepos", 1], {
          owner: "fixture-org",
          name: "web",
          codeForge: "gitlab",
        })
        .set(QUALITY, ["passingScore"], 1),
    expect: [],
  },
  {
    name: "valid: one repository forge inherited from a single codeForges entry",
    base: "minimal",
    mutate: (f) =>
      f
        .set(F, ["codeForges"], ["github"])
        .set(F, ["repositories"], [{ owner: "o", name: "r" }])
        .set(
          FOREMAN,
          ["requiredRepos"],
          [{ owner: "o", name: "r", codeForge: "github" }],
        ),
    expect: [],
  },
  {
    name: "valid: a scope stage may carry gates",
    base: "full",
    mutate: (f) =>
      f.set(F, [...DELIVER, "gates"], {
        ship: { prompt: "Ship it?", outputs: "yes or no" },
      }),
    expect: [],
  },

  // ----- layout and files ----------------------------------------------------
  {
    name: "missing factory.yaml",
    base: "minimal",
    mutate: (f) => f.remove(F),
    expect: [["layout/missing-factory", ROOT]],
  },
  {
    name: "factory.yaml is a directory",
    base: "minimal",
    mutate: (f) => f.remove(F).mkdir(F),
    expect: [["file/not-a-file", F]],
  },
  {
    name: "factory.yaml is a symlink",
    base: "minimal",
    mutate: (f) =>
      f.write("real.yaml", f.read(F)).remove(F).symlink("real.yaml", F),
    expect: [["file/symlink", F]],
  },
  {
    name: "worker directory without worker.md",
    base: "full",
    mutate: (f) => f.mkdir("workers/empty"),
    expect: [["layout/missing-resource-file", "workers/empty"]],
    warningsOnly: true,
  },
  {
    name: "runner with .yml extension",
    base: "full",
    mutate: (f) => f.write("runners/extra.yml", "platform:\n  os: windows\n"),
    expect: [["layout/unexpected-entry", "runners/extra.yml"]],
    warningsOnly: true,
  },
  {
    name: "worker.md is a symlink",
    base: "full",
    mutate: (f) =>
      f
        .write("elsewhere.md", f.read(REVIEWER))
        .remove(REVIEWER)
        .symlink("../../elsewhere.md", REVIEWER),
    expect: [["file/symlink", REVIEWER]],
  },
  {
    name: "worker directory is a symlink",
    base: "full",
    mutate: (f) => f.symlink("foreman", "workers/ghost", "dir"),
    expect: [["file/symlink", "workers/ghost"]],
  },
  {
    name: "prompt file is a symlink",
    base: "full",
    mutate: (f) =>
      f
        .write("other.md", "x")
        .remove("stages/triage.md")
        .symlink("../other.md", "stages/triage.md"),
    expect: [["file/symlink", F]],
  },
  {
    name: "prompt file below a symlinked directory",
    base: "full",
    mutate: (f) =>
      f
        .write("real-stages/triage.md", "x")
        .remove("stages")
        .symlink("real-stages", "stages", "dir"),
    expect: [["file/symlink", F]],
  },
  {
    name: "symlink inside a skills tree (warning)",
    base: "full",
    mutate: (f) => f.symlink("release-notes", "skills/alias", "dir"),
    expect: [["file/symlink", "skills/alias"]],
    warningsOnly: true,
  },
  {
    name: "unreadable file",
    base: "full",
    skip: isRoot || process.platform === "win32",
    mutate: (f) => chmodSync(f.path("webhooks/simple.yaml"), 0o000),
    expect: [["file/read-error", "webhooks/simple.yaml"]],
  },
  {
    name: "file is not UTF-8",
    base: "full",
    mutate: (f) =>
      f.write(
        "webhooks/simple.yaml",
        new Uint8Array([0x73, 0x3a, 0x20, 0xff, 0xfe, 0x0a]),
      ),
    expect: [["file/encoding", "webhooks/simple.yaml"]],
  },
  {
    name: "YAML syntax error",
    base: "minimal",
    mutate: (f) => f.write(F, "name: [unclosed\n"),
    expect: [["yaml/syntax", F]],
  },
  {
    name: "YAML warning (unknown tag)",
    base: "full",
    mutate: (f) =>
      f.write("webhooks/simple.yaml", "secretName: !custom SIMPLE_TOKEN\n"),
    expect: [["yaml/warning", "webhooks/simple.yaml"]],
    warningsOnly: true,
  },
  {
    name: "duplicate mapping key",
    base: "full",
    mutate: (f) =>
      f.write("webhooks/simple.yaml", "secretName: A\nsecretName: B\n"),
    expect: [["yaml/duplicate-key", "webhooks/simple.yaml"]],
  },
  {
    name: "duplicate key in frontmatter",
    base: "full",
    mutate: (f) =>
      f.write(
        REVIEWER,
        "---\nworkerRole: review\nworkerRole: review\n---\nBody\n",
      ),
    expect: [["yaml/duplicate-key", REVIEWER]],
  },
  {
    name: "several YAML documents",
    base: "full",
    mutate: (f) =>
      f.write("webhooks/simple.yaml", "secretName: A\n---\nsecretName: B\n"),
    expect: [["yaml/multiple-documents", "webhooks/simple.yaml"]],
  },
  {
    name: "YAML file is a sequence",
    base: "full",
    mutate: (f) => f.write("webhooks/simple.yaml", "- secretName: A\n"),
    expect: [["yaml/not-mapping", "webhooks/simple.yaml"]],
  },
  {
    name: "YAML file is empty",
    base: "full",
    mutate: (f) => f.write("webhooks/simple.yaml", "# nothing\n"),
    expect: [["yaml/not-mapping", "webhooks/simple.yaml"]],
  },
  {
    name: "frontmatter is a scalar",
    base: "full",
    mutate: (f) => f.write(REVIEWER, "---\njust text\n---\nBody\n"),
    expect: [["yaml/not-mapping", REVIEWER]],
  },
  {
    name: "value without JSON equivalent",
    base: "full",
    mutate: (f) => f.set("runners/linux-small.yaml", ["x-limit"], Infinity),
    expect: [["yaml/unsupported-value", "runners/linux-small.yaml"]],
  },
  {
    name: "Markdown file without opening fence",
    base: "full",
    mutate: (f) => f.write(REVIEWER, "workerRole: review\n---\nBody\n"),
    expect: [["frontmatter/missing-open", REVIEWER]],
  },
  {
    name: "Markdown file without closing fence",
    base: "full",
    mutate: (f) => f.write(REVIEWER, "---\nworkerRole: review\nBody\n"),
    expect: [["frontmatter/missing-close", REVIEWER]],
  },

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

  // ----- x-ofs ---------------------------------------------------------------
  {
    name: "x-ofs: unknown stage key",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "retries"], 2),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "x-ofs: bad session value",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "session"], "sometimes"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: maxVisits below 1",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "maxVisits"], 0),
    expect: [["schema/minimum", F]],
  },
  {
    name: "x-ofs: check without run",
    base: "full",
    mutate: (f) => f.del(F, [...CODE, "x-ofs", "checks", 0, "run"]),
    expect: [["schema/required", F]],
  },
  {
    name: "x-ofs: empty gate answers",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "answers"], []),
    expect: [["schema/min-items", F]],
  },
  {
    name: "x-ofs: stage keys at factory level",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "session"], "fresh"),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "x-ofs: source without git or path",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "sources", 1], { ref: "main" }),
    expect: [["schema/one-of", F]],
  },
  {
    name: "x-ofs: absolute source path",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "sources", 1], { path: "/srv/components" }),
    expect: [["schema/pattern", F]],
  },
  {
    name: "x-ofs: permissions not an object",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "permissions"], ["read"]),
    expect: [["schema/type", F]],
  },
  {
    name: "x-ofs: permissions with an unknown key",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "permissions", "allow"], ["read"]),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "x-ofs: permission rule without action",
    base: "full",
    mutate: (f) => f.del(F, ["x-ofs", "permissions", "rules", 0, "action"]),
    expect: [["schema/required", F]],
  },
  {
    name: "x-ofs: permission rule with a bad location",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "permissions", "rules", 0, "location"], "nearby"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: unknown MCP transport",
    base: "full",
    mutate: (f) =>
      f.set(F, ["mcpServers", "docs", "x-ofs", "transport"], "websocket"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: unknown key on a worker MCP server",
    base: "full",
    mutate: (f) =>
      f.set(IMPL, ["mcpServers"], {
        tracker: { command: "tracker-mcp", "x-ofs": { retries: 2 } },
      }),
    expect: [["schema/unknown-property", IMPL]],
  },
  {
    name: "x-ofs: duplicate check names",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "checks", 1], {
        name: "unit",
        run: "npm run lint",
      }),
    expect: [["x-ofs/duplicate-check-name", F]],
  },
  {
    name: "x-ofs: outputSchema is not a JSON Schema",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "outputSchema"], { type: 12 }),
    expect: [["x-ofs/invalid-output-schema", F]],
  },
  {
    name: "x-ofs: turn limits on a stage and as a factory default are valid",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "defaults", "turn"], { stallSeconds: 600 });
      f.set(F, [...CODE, "x-ofs", "turn"], {
        stallSeconds: 3600,
        maxSeconds: 7200,
      });
    },
    expect: [],
  },
  {
    name: "x-ofs: unknown key under turn",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "turn"], {
        stallSeconds: 1800,
        timeoutSeconds: 1800,
      }),
    expect: [["x-ofs/unknown-turn-key", F]],
  },
  {
    name: "x-ofs: a turn limit that is not a whole number of seconds",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "turn"], { stallSeconds: 90.5 }),
    expect: [["x-ofs/invalid-turn-seconds", F]],
  },
  {
    name: "x-ofs: turn.stallSeconds under a minute",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "defaults", "turn"], { stallSeconds: 30 }),
    expect: [["x-ofs/turn-stall-too-short", F]],
  },
  {
    name: "x-ofs: turn.maxSeconds under a minute",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "turn"], { maxSeconds: 59 }),
    expect: [["x-ofs/turn-max-too-short", F]],
  },
  {
    name: "x-ofs: a turn limit written with no value at all",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "turn"], { stallSeconds: null }),
    expect: [["x-ofs/invalid-turn-seconds", F]],
  },
  {
    name: "x-ofs: turn.maxSeconds below the factory's stall limit",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "defaults", "turn"], { stallSeconds: 600 });
      f.set(F, [...CODE, "x-ofs", "turn"], { maxSeconds: 300 });
    },
    expect: [["x-ofs/turn-max-below-stall", F]],
  },
  {
    // The maximum in effect is the factory's; the stage raises only its own stall limit over it.
    name: "x-ofs: a stage's stallSeconds above the factory's maxSeconds",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "defaults", "turn"], {
        stallSeconds: 600,
        maxSeconds: 900,
      });
      f.set(F, [...CODE, "x-ofs", "turn"], { stallSeconds: 1200 });
    },
    expect: [["x-ofs/turn-max-below-stall", F]],
  },
  {
    name: "gate with both when and x-ofs.openIf",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "gates", "auto", "when"], "Sometimes."),
    expect: [["gate/openif-with-when", F]],
  },
  {
    name: "proof: plan gate not declared on the stage",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "x-ofs", "proofPlan"], { gate: "nope" }),
    expect: [["proof/invalid-plan-gate", F]],
  },
  {
    name: "proof: plan gate opens by a command",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "x-ofs", "proofPlan"], { gate: "auto" }),
    expect: [["proof/invalid-plan-gate", F]],
  },
  {
    name: "proof: plan gate approve is not an answer",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "x-ofs", "proofPlan"], {
        gate: "signoff",
        approve: ["maybe"],
      }),
    expect: [["proof/invalid-plan-gate", F]],
  },
  {
    name: "proof: evidence without a plan stage",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "evidence"], "collect"),
    expect: [["proof/invalid-evidence-stage", F]],
  },
  {
    name: "proof: x-ofs.evidence has an unknown value",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "evidence"], "later"),
    expect: [["schema/enum", F]],
  },

  // ----- x-ofs improve (docs/improve.md) -------------------------------------------
  {
    name: "improve: settings and an opted-in scorer are valid",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["x-ofs", "improve"], {
          minSignals: 4,
          minTasks: 3,
          worker: "implementer",
          maxTurns: 2,
        })
        .set(QUALITY, ["x-improve"], true),
    expect: [],
  },
  {
    name: "improve: x-improve is not a boolean",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["x-improve"], "yes"),
    expect: [["x-ofs/invalid-x-improve", QUALITY]],
  },
  {
    name: "improve: the worker does not exist",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "improve"], { worker: "ghost" }),
    expect: [["x-ofs/unknown-improve-worker", F]],
  },
  {
    name: "improve: an unknown settings key",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "improve"], { schedule: "daily" }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "improve: zero turns",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "improve"], { maxTurns: 0 }),
    expect: [["schema/minimum", F]],
  },
  // Warp's own key stays refused: the open spec has no field for it (docs/improve.md says how the two map).
  {
    name: "improve: Warp's selfImprovement key on a scorer",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["selfImprovement"], true),
    expect: [["schema/unknown-property", QUALITY]],
  },

  // ----- x-ofs review policy (docs/review.md) ----------------------------------
  {
    name: "review: a role on every worker and a review stage are valid",
    base: "full",
    mutate: (f) =>
      allRoles(f)
        .set(F, [...CHECK, "x-ofs", "review"], true)
        .set(F, ["x-ofs", "risk"], {
          default: "medium",
          rules: [{ tier: "high", paths: ["migrations/**"] }],
        }),
    expect: [],
  },
  {
    name: "review: roles on some workers but not on all",
    base: "full",
    mutate: (f) =>
      f.set(IMPL, ["x-role"], "worker").set(REVIEWER, ["x-role"], "reviewer"),
    expect: [["roles/partial", F]],
    warningsOnly: true,
  },
  {
    name: "review: x-role is not a role name",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-role"], "code reviewer"),
    expect: [["x-ofs/invalid-role", REVIEWER]],
  },
  {
    name: "review: x-role and x-ofs.role disagree",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-ofs"], { role: "worker" }),
    expect: [["x-ofs/invalid-role", REVIEWER]],
  },
  {
    name: "review: unknown key in a worker x-ofs",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["x-ofs"], { rol: "reviewer" }),
    expect: [["schema/unknown-property", REVIEWER]],
  },
  {
    name: "review: review stage staffed by a worker without a role",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "x-ofs", "review"], true),
    expect: [["x-ofs/review-without-role", F]],
  },
  {
    name: "review: review stage with an outputSchema",
    base: "full",
    mutate: (f) => allRoles(f).set(F, [...CODE, "x-ofs", "review"], true),
    expect: [["x-ofs/invalid-review", F]],
  },
  {
    name: "review: review author is not a worker",
    base: "full",
    mutate: (f) =>
      allRoles(f).set(F, [...CHECK, "x-ofs", "review"], { author: "ghost" }),
    expect: [["x-ofs/invalid-review", F]],
  },
  {
    name: "review: risk rule without a condition",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "risk"], { rules: [{ tier: "high" }] }),
    expect: [["schema/any-of", F]],
  },
  {
    name: "review: risk rule with an unknown tier",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "risk"], { default: "critical" }),
    expect: [["schema/enum", F]],
  },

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
          sources: [{ git: `file://${f.path("../no-repo")}` }],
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

  // ----- §5.1 factory ----------------------------------------------------------
  {
    name: "several forges and a repository without codeForge",
    base: "full",
    mutate: (f) =>
      f.set(F, ["repositories", 3], { owner: "fixture-org", name: "docs" }),
    expect: [["factory/repository-missing-forge", F]],
  },
  {
    name: "repository on a forge not in codeForges (warning)",
    base: "full",
    mutate: (f) =>
      f.set(F, ["repositories", 3], {
        owner: "fixture-org",
        name: "docs",
        codeForge: "bitbucket",
      }),
    expect: [["factory/unknown-forge", F]],
    warningsOnly: true,
  },
  {
    name: "repository declared twice",
    base: "full",
    mutate: (f) =>
      f.set(F, ["repositories", 3], {
        owner: "fixture-org",
        name: "tools",
        codeForge: "github",
        deferred: true,
      }),
    expect: [["factory/duplicate-repository", F]],
  },
  {
    name: "repository declared twice via the single-forge default",
    base: "minimal",
    mutate: (f) =>
      f.set(F, ["codeForges"], ["github"]).set(
        F,
        ["repositories"],
        [
          { owner: "o", name: "r" },
          { owner: "o", name: "r", codeForge: "github" },
        ],
      ),
    expect: [["factory/duplicate-repository", F]],
  },
  {
    name: "requiredRepos entry not declared",
    base: "full",
    mutate: (f) => f.set(IMPL, ["requiredRepos", 0, "owner"], "someone-else"),
    expect: [["repos/unknown-required-repo", IMPL]],
  },
  {
    name: "automation requiredRepos entry on the wrong forge",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["requiredRepos", 0, "codeForge"], "gitlab"),
    expect: [["repos/unknown-required-repo", NIGHTLY]],
  },
  {
    name: "requiredRepos entry ambiguous across forges",
    base: "full",
    mutate: (f) => f.del(IMPL, ["requiredRepos", 0, "codeForge"]),
    expect: [["repos/ambiguous-required-repo", IMPL]],
  },

  // ----- §5.2 workers ----------------------------------------------------------
  {
    name: "no worker at all",
    base: "minimal",
    mutate: (f) => f.remove("workers"),
    expect: [["workers/none", ROOT]],
  },
  {
    name: "no foreman",
    base: "minimal",
    mutate: (f) => f.set(FOREMAN, ["workerRole"], "custom"),
    expect: [["workers/no-foreman", ROOT]],
  },
  {
    name: "workerRole null defaults to custom (no foreman)",
    base: "minimal",
    mutate: (f) => f.set(FOREMAN, ["workerRole"], null),
    expect: [["workers/no-foreman", ROOT]],
  },
  {
    name: "two foremen",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["workerRole"], "foreman"),
    expect: [["workers/multiple-foremen", REVIEWER]],
  },
  {
    name: "spawnableBy names a missing worker",
    base: "minimal",
    mutate: (f) =>
      f.write(
        "workers/helper/worker.md",
        "---\nspawnableBy: [foreman, ghost]\n---\nHelp.\n",
      ),
    expect: [["workers/unknown-spawner", "workers/helper/worker.md"]],
  },
  {
    name: "spawnableBy with a blueprint",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["spawnableBy"], ["foreman"]),
    expect: [["workers/spawnable-by-with-blueprint", REVIEWER]],
  },
  {
    name: "worker runner missing",
    base: "full",
    mutate: (f) => f.set(IMPL, ["runner"], "ghost"),
    expect: [["runner/not-found", IMPL]],
  },
  {
    name: "workerDefaults runner missing",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["workerDefaults", "runner"], "ghost")
        .set(F, ["scorerDefaults", "runner"], "mac-large"),
    expect: [["runner/not-found", F]],
  },
  {
    name: "scorerDefaults runner missing",
    base: "full",
    mutate: (f) => f.set(F, ["scorerDefaults", "runner"], "ghost"),
    expect: [["runner/not-found", F]],
  },
  {
    name: "automation runner missing",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["runner"], "ghost"),
    expect: [["runner/not-found", NIGHTLY]],
  },
  {
    name: "scorer runner missing",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["runner"], "ghost"),
    expect: [["runner/not-found", QUALITY]],
  },
  {
    name: "correctness scorer runner missing",
    base: "full",
    mutate: (f) => f.set(CORE, ["correctnessScorer", "runner"], "ghost"),
    expect: [["runner/not-found", CORE]],
  },
  {
    name: "runner referenced but its file fails to parse still exists",
    base: "full",
    mutate: (f) => f.write("runners/mac-large.yaml", "platform: [\n"),
    expect: [["yaml/syntax", "runners/mac-large.yaml"]],
  },

  // ----- §5.3 blueprint ----------------------------------------------------------
  {
    name: "prompt file missing",
    base: "full",
    mutate: (f) => f.remove("stages/triage.md"),
    expect: [["blueprint/prompt-file-missing", F]],
  },
  {
    name: "prompt file is a directory",
    base: "full",
    mutate: (f) => f.remove("stages/triage.md").mkdir("stages/triage.md"),
    expect: [["blueprint/prompt-file-missing", F]],
  },
  {
    name: "prompt file outside the root",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "triage", "prompt", "file"], "../outside.md"),
    expect: [["blueprint/prompt-file-outside-root", F]],
  },
  {
    name: "prompt file absolute",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "triage", "prompt", "file"], "/etc/hosts"),
    expect: [["blueprint/prompt-file-outside-root", F]],
  },
  {
    name: "root scope worker is not the foreman",
    base: "full",
    mutate: (f) => f.set(F, ["blueprint", "worker"], "reviewer"),
    expect: [["blueprint/root-not-foreman", F]],
  },
  {
    name: "root scope worker does not exist",
    base: "full",
    mutate: (f) => f.set(F, ["blueprint", "worker"], "ghost"),
    expect: [["blueprint/unknown-worker", F]],
  },
  {
    name: "stage worker does not exist",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "worker"], "ghost"),
    expect: [["blueprint/unknown-worker", F]],
  },
  {
    name: "stage name reused in a nested scope",
    base: "full",
    mutate: (f) =>
      f.set(F, [...DELIVER, "stages", "wrapup"], {
        worker: "implementer",
        prompt: "p",
        to: "end",
      }),
    expect: [["blueprint/duplicate-stage-name", F]],
  },
  {
    name: "start targets end",
    base: "full",
    mutate: (f) => f.set(F, ["blueprint", "start", "to"], "end"),
    expect: [["blueprint/start-to-end", F]],
  },
  {
    name: "nested start targets end in a list",
    base: "full",
    mutate: (f) =>
      f.set(
        F,
        [...DELIVER, "start", "to"],
        [
          { stage: "code", when: "a" },
          { stage: "end", when: "b" },
        ],
      ),
    expect: [["blueprint/start-to-end", F]],
  },
  {
    name: "edge to an unknown stage",
    base: "full",
    mutate: (f) => f.set(F, [...STAGES, "triage", "to", 0, "stage"], "ghost"),
    expect: [["blueprint/unknown-target", F]],
  },
  {
    name: "start to an unknown stage",
    base: "full",
    mutate: (f) =>
      f.set(
        F,
        ["blueprint", "start", "to"],
        [
          { stage: "triage", when: "a" },
          { stage: "ghost", when: "b" },
        ],
      ),
    expect: [["blueprint/unknown-target", F]],
  },
  {
    name: "edge to a stage of another scope",
    base: "full",
    mutate: (f) => f.set(F, [...STAGES, "wrapup", "to"], "code"),
    expect: [["blueprint/target-not-sibling", F]],
  },
  {
    name: "end unreachable in a nested scope",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "to"], "code"),
    expect: [["blueprint/end-unreachable", F]],
  },
  {
    name: "end unreachable in the root scope",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["blueprint", "start", "to"], "hotfix")
        .set(F, [...STAGES, "hotfix", "to"], "hotfix"),
    expect: [["blueprint/end-unreachable", F]],
  },
  {
    name: "worker contains a scope staffed by itself",
    base: "full",
    mutate: (f) =>
      f.set(F, CODE, {
        worker: "implementer",
        start: { to: "inner" },
        stages: { inner: { worker: "implementer", prompt: "p", to: "end" } },
        to: "check",
      }),
    expect: [["blueprint/containment-cycle", F]],
  },
  {
    name: "worker containment cycle across two levels",
    base: "full",
    mutate: (f) =>
      f
        .set(F, CHECK, {
          worker: "reviewer",
          start: { to: "inner" },
          stages: {
            inner: {
              worker: "implementer",
              start: { to: "leaf" },
              stages: {
                leaf: { worker: "implementer", prompt: "p", to: "end" },
              },
              to: "end",
            },
          },
          to: "end",
        })
        .set(DEPTH, ["stages"], ["leaf"]),
    expect: [["blueprint/containment-cycle", F]],
  },
  {
    name: "foreman staffed inside a nested scope",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "worker"], "foreman"),
    expect: [["blueprint/foreman-in-nested-scope", F]],
  },
  {
    name: "foreman drives a nested scope",
    base: "full",
    mutate: (f) => f.set(F, [...DELIVER, "worker"], "foreman"),
    expect: [["blueprint/foreman-in-nested-scope", F]],
  },

  // ----- §5.4 automations --------------------------------------------------------
  {
    name: "automation worker missing",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["worker"], "ghost"),
    expect: [["automations/unknown-worker", NIGHTLY]],
  },
  {
    name: "automation stage without a blueprint",
    base: "minimal",
    mutate: (f) =>
      f.write(
        "automations/a/automation.md",
        "---\nstage: triage\ntriggers:\n  - provider: github\n    event: push\n---\nGo.\n",
      ),
    expect: [
      ["automations/stage-without-blueprint", "automations/a/automation.md"],
    ],
  },
  {
    name: "automation stage missing",
    base: "full",
    mutate: (f) => f.set(INTAKE, ["stage"], "ghost"),
    expect: [["automations/unknown-stage", INTAKE]],
  },
  {
    name: "automation targets a nested stage",
    base: "full",
    mutate: (f) => f.set(INTAKE, ["stage"], "code"),
    expect: [],
  },
  {
    name: "two unnamed schedules",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["triggers", 3], {
        provider: "schedule",
        event: "cron_fired",
        schedule: { name: null, cron: "@daily" },
      }),
    expect: [["automations/multiple-unnamed-schedules", NIGHTLY]],
  },
  {
    name: "two schedules with one name",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["triggers", 3], {
        provider: "schedule",
        event: "cron_fired",
        schedule: { name: "weekly", cron: "@daily" },
      }),
    expect: [["automations/duplicate-schedule-name", NIGHTLY]],
  },

  // ----- §5.6 webhooks -----------------------------------------------------------
  {
    name: "delivery id header not a header name",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "X Delivery"),
    expect: [["webhooks/invalid-header-name", ALERTS]],
  },
  {
    name: "delivery id header is Authorization",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "Authorization"),
    expect: [["webhooks/credential-header", ALERTS]],
  },
  {
    name: "delivery id header carries an API key",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "X-Api-Key"),
    expect: [["webhooks/credential-header", ALERTS]],
  },
  {
    name: "delivery id header that looks like a token (warning only)",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "X-Idempotency-Token"),
    expect: [["webhooks/credential-header", ALERTS]],
    warningsOnly: true,
  },

  // ----- §5.7 scorers ------------------------------------------------------------
  {
    name: "scorer rubric empty",
    base: "full",
    mutate: (f) => f.body(QUALITY, "  \n\n"),
    expect: [["scorers/empty-rubric", QUALITY]],
  },
  {
    name: "scorer names not unique",
    base: "full",
    mutate: (f) => f.set(DEPTH, ["name"], "Code quality"),
    expect: [["scorers/duplicate-name", DEPTH]],
  },
  {
    name: "scorer label values not unique",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["labels", 1, "value"], "good"),
    expect: [["scorers/duplicate-label", QUALITY]],
  },
  {
    name: "no passing label",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["labels", 0, "score"], 0.4),
    expect: [["scorers/no-passing-label", QUALITY]],
  },
  {
    name: "no failing label",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["labels", 1, "score"], 0.5),
    expect: [["scorers/no-failing-label", QUALITY]],
  },
  {
    name: "scorer worker missing",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["workers"], ["implementer", "ghost"]),
    expect: [["scorers/unknown-worker", QUALITY]],
  },
  {
    name: "scorer stages without a blueprint",
    base: "minimal",
    mutate: (f) =>
      f.write(
        "scorers/s/scorer.md",
        "---\nname: S\nstages: [x]\nlabels:\n  - {value: a, score: 1}\n  - {value: b, score: 0}\npassingScore: 0.5\n---\nRubric.\n",
      ),
    expect: [["scorers/stage-without-blueprint", "scorers/s/scorer.md"]],
  },
  {
    name: "scorer stage missing",
    base: "full",
    mutate: (f) => f.set(DEPTH, ["stages"], ["check", "ghost"]),
    expect: [["scorers/unknown-stage", DEPTH]],
  },

  // ----- §5.8 benchmarks ---------------------------------------------------------
  {
    name: "suite names not unique",
    base: "full",
    mutate: (f) => f.set(STAGE_BENCH, ["name"], "Core"),
    expect: [["benchmarks/duplicate-suite-name", STAGE_BENCH]],
  },
  {
    name: "suite worker missing",
    base: "full",
    mutate: (f) => f.set(CORE, ["worker"], "ghost"),
    expect: [["benchmarks/unknown-worker", CORE]],
  },
  {
    name: "suite stage without a blueprint",
    base: "minimal",
    mutate: (f) => f.write("benchmarks/b/suite.yaml", "name: B\nstage: x\n"),
    expect: [["benchmarks/stage-without-blueprint", "benchmarks/b/suite.yaml"]],
  },
  {
    name: "suite stage missing",
    base: "full",
    mutate: (f) => f.set(STAGE_BENCH, ["stage"], "ghost"),
    expect: [["benchmarks/unknown-stage", STAGE_BENCH]],
  },
  {
    name: "listed task without a file",
    base: "full",
    mutate: (f) => f.remove("benchmarks/core/tasks/second.yaml"),
    expect: [["benchmarks/missing-task-file", CORE]],
  },
  {
    name: "task file not listed",
    base: "full",
    mutate: (f) =>
      f.write(
        "benchmarks/core/tasks/third.yaml",
        "title: T\nprompt: P\nsuccessCriteria: S\n",
      ),
    expect: [
      ["benchmarks/unlisted-task-file", "benchmarks/core/tasks/third.yaml"],
    ],
  },
  {
    name: "task file present but suite has no tasks list",
    base: "full",
    mutate: (f) =>
      f.write(
        "benchmarks/whole-task/tasks/t.yaml",
        "title: T\nprompt: P\nsuccessCriteria: S\n",
      ),
    expect: [
      ["benchmarks/unlisted-task-file", "benchmarks/whole-task/tasks/t.yaml"],
    ],
  },
  {
    name: "configuration overrides a missing worker",
    base: "full",
    mutate: (f) =>
      f.set(CORE, ["configurations", 0, "workers", 0, "worker"], "ghost"),
    expect: [["benchmarks/unknown-configuration-worker", CORE]],
  },
  {
    name: "configuration names not unique",
    base: "full",
    mutate: (f) => f.set(CORE, ["configurations", 1, "name"], "small-model"),
    expect: [["benchmarks/duplicate-configuration-name", CORE]],
  },
];

function key([code, file]: Expected): string {
  return `${code} @ ${file}`;
}

const created: Fixture[] = [];
afterAll(() => created.forEach((f) => f.cleanup()));

describe("validateFactory fixture cases", () => {
  for (const c of cases) {
    it.skipIf(c.skip === true)(c.name, async () => {
      const fixture = Fixture.copy(c.base);
      created.push(fixture);
      c.mutate?.(fixture);
      const { diagnostics } = await validateFactory(
        fixture.root,
        c.options?.(fixture) ?? {},
      );
      const actual = [
        ...new Set(
          diagnostics.map((d) => key([d.code as Code, d.file ?? ROOT])),
        ),
      ].sort();
      expect(actual, JSON.stringify(diagnostics, null, 2)).toEqual(
        [...new Set(c.expect.map(key))].sort(),
      );
      if (c.warningsOnly)
        expect(diagnostics.every((d) => d.severity === "warning")).toBe(true);
      for (const d of diagnostics) {
        expect(d.file ?? "").not.toMatch(/^\/|^[A-Za-z]:|\\/);
        expect(d.message).not.toContain(fixture.root);
        expect(d.message).not.toContain(dirname(fixture.root));
      }
    });
  }
});

// ----- graph rules that inline factories cannot reach (the schema rejects them first) -----

async function effectiveOf(base: Base): Promise<EffectiveFactory> {
  const fixture = Fixture.copy(base);
  created.push(fixture);
  const { effective, diagnostics } = await validateFactory(fixture.root);
  expect(diagnostics).toEqual([]);
  if (!effective) throw new Error("no effective factory");
  return effective;
}

function rename(stages: Record<string, Stage>, from: string, to: string): void {
  const stage = stages[from]!;
  delete stages[from];
  stages[to] = { ...stage, name: to };
}

interface GraphCase {
  name: string;
  mutate: (e: EffectiveFactory) => void;
  expect: Code[];
}

const graphCases: GraphCase[] = [
  {
    name: "expanded stage named end",
    mutate: (e) => rename(e.blueprint!.root.stages, "hotfix", "end"),
    expect: ["blueprint/invalid-stage-name"],
  },
  {
    name: "expanded stage name with a slash",
    mutate: (e) => rename(e.blueprint!.root.stages, "hotfix", "a/b"),
    expect: ["blueprint/invalid-stage-name"],
  },
  {
    name: "expanded stage name empty",
    mutate: (e) => rename(e.blueprint!.root.stages, "hotfix", ""),
    expect: ["blueprint/invalid-stage-name"],
  },
  {
    name: "no effective workers",
    mutate: (e) => void (e.workers = {}),
    expect: ["workers/none", "blueprint/unknown-worker"],
  },
];

describe("checkEffective on expanded graphs", () => {
  for (const c of graphCases) {
    it(c.name, async () => {
      const effective = await effectiveOf("full");
      c.mutate(effective);
      const codes = [
        ...new Set(checkEffective(effective).map((d) => d.code)),
      ].sort();
      expect(codes).toEqual([...c.expect].sort());
    });
  }
});

describe("rule coverage", () => {
  it("every registered diagnostic code has at least one invalid case", () => {
    const covered = new Set<string>([
      ...cases.flatMap((c) => c.expect.map(([code]) => code)),
      ...graphCases.flatMap((c) => c.expect),
    ]);
    const missing = Object.keys(CODES).filter((code) => !covered.has(code));
    expect(missing).toEqual([]);
  });

  it("cases only expect registered codes", () => {
    const unknown = cases
      .flatMap((c) => c.expect.map(([code]) => code))
      .filter((code) => !(code in CODES));
    expect(unknown).toEqual([]);
  });
});
