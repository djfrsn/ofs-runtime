// @module-tag protection
/**
 * The reason a refused proposal gives for each place of the control view it changes: the rule
 * names the control, so a person reading the refusal knows what the proposal tried to loosen.
 */
import { describe, expect, it } from "vitest";
import { describePointer } from "../../src/improve/control-view.js";

const reason = (ptr: string) => {
  const r = describePointer(ptr);
  return `${r.rule}: ${r.message}`;
};

describe("a change of the factory's x-ofs", () => {
  it.each([
    [
      "/x-ofs/sources/shared/git",
      "structure: changes the component sources (x-ofs.sources)",
    ],
    [
      "/x-ofs/proof/setup",
      "proof: changes x-ofs.proof.setup: a proposal may only turn allowUnproven off and mutation on",
    ],
    [
      "/x-ofs/proof",
      "proof: changes x-ofs.proof: a proposal may only turn allowUnproven off and mutation on",
    ],
    ["/x-ofs/defaults/commit", "structure: changes x-ofs.defaults.commit"],
    ["/x-ofs/defaults", "structure: changes x-ofs.defaults"],
    ["/x-ofs/other/key", "structure: changes x-ofs.other.key of the factory"],
  ])("%s is refused with its own reason", (ptr, expected) => {
    expect(reason(ptr)).toBe(expected);
  });
});

describe("a change of how runs are judged and tested", () => {
  it.each([
    [
      "/loaded/scorers/quality/data",
      "scorer: changes scorers/quality: a proposal may not change how runs are judged",
    ],
    [
      "/loaded/scorers",
      "scorer: changes scorers/: a proposal may not change how runs are judged",
    ],
    [
      "/loaded/scorerDefaults",
      "scorer: changes scorerDefaults: a proposal may not change how runs are judged",
    ],
    [
      "/loaded/benchmarks",
      "benchmark: changes the benchmark suite : a proposal may not change its own test",
    ],
    [
      "/loaded/automations/nightly/body",
      "structure: changes automations/nightly",
    ],
    ["/loaded", "structure: changes /"],
  ])("%s is refused with its own reason", (ptr, expected) => {
    expect(reason(ptr)).toBe(expected);
  });
});

describe("a change of a worker", () => {
  it.each([
    [
      "/workers/reviewer/ext/x-ofs/role",
      "review: changes the role of worker reviewer: roles decide who reviews",
    ],
    [
      "/workers/implementer/ext/x-ofs/other",
      "worker: changes ext of worker implementer, which a proposal may not change",
    ],
    [
      "/workers/implementer/ext/x-other",
      "worker: changes ext of worker implementer, which a proposal may not change",
    ],
    ...["secrets", "hooks", "networkPolicy", "runner", "requiredRepos"].map(
      (field) => [
        `/workers/implementer/${field}/0`,
        `permission: changes ${field} of worker implementer: that can widen what the worker can reach`,
      ],
    ),
    [
      "/workers/implementer/local",
      "worker: changes local of worker implementer, which a proposal may not change",
    ],
    [
      "/workers",
      "worker: changes a field of worker , which a proposal may not change",
    ],
  ])("%s is refused with its own reason", (ptr, expected) => {
    expect(reason(ptr)).toBe(expected);
  });
});

describe("a change of a stage's x-ofs or of the graph", () => {
  it.each([
    [
      "/blueprint/stages/plan/x-ofs/proofPlan/gate",
      "proof: removes or changes x-ofs.proofPlan of stage plan",
    ],
    [
      "/blueprint/stages/build/x-ofs/evidence",
      "proof: removes or changes x-ofs.evidence of stage build",
    ],
    [
      "/blueprint/stages/build/x-ofs/outputSchema/type",
      "structure: changes the output schema of stage build: an existing schema may not change",
    ],
    [
      "/blueprint/stages/build/x-ofs/x-note",
      "structure: changes x-ofs.x-note of stage build",
    ],
    ["/blueprint/x-ofs", "structure: changes x-ofs. of stage "],
    [
      "/blueprint/stages/outer/scope/stages/inner",
      "structure: adds or removes stage inner: a proposal may change prompts and settings, not the blueprint's graph",
    ],
    [
      "/blueprint/stages/outer/scope/stages/inner/worker",
      "structure: changes the blueprint's graph (stage inner, worker): a proposal may change prompts and settings, not the graph",
    ],
    [
      "/blueprint/worker",
      "structure: changes the blueprint's graph (worker): a proposal may change prompts and settings, not the graph",
    ],
  ])("%s is refused with its own reason", (ptr, expected) => {
    expect(reason(ptr)).toBe(expected);
  });
});

describe("a change of anything else in the control view", () => {
  it.each([
    ["/foreman", "structure: changes foreman, which a proposal may not change"],
    [
      "/repositories/0/url",
      "structure: changes repositories.0.url, which a proposal may not change",
    ],
    [
      "/components/a~1b/c~0d",
      "structure: changes components.a/b.c~d, which a proposal may not change",
    ],
  ])("%s is refused with its own reason", (ptr, expected) => {
    expect(reason(ptr)).toBe(expected);
  });
});
