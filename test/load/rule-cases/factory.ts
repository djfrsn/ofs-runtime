/** Rule cases: The factory, workers and blueprint (§5.1–§5.3). */
import {
  F,
  FOREMAN,
  IMPL,
  REVIEWER,
  NIGHTLY,
  QUALITY,
  DEPTH,
  CORE,
  ROOT,
  STAGES,
  DELIVER,
  CODE,
  CHECK,
  type Case,
} from "./support.js";

export const FACTORY_CASES: Case[] = [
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
];
