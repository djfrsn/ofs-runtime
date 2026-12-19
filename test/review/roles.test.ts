/**
 * Role resolution and reviewer selection on three machine configurations (Anthropic only,
 * OpenAI only, mixed): the fallback order family -> model -> new session, ties, the `family`
 * override, escalation with and without an escalation model.
 */
import type { RoleMapping } from "../../src/review/roles.js";
import { describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import type {
  EffectiveFactory,
  EffectiveWorker,
} from "../../src/model/types.js";
import { parseConfig } from "../../src/registry/config.js";
import {
  applyRoles,
  deriveFamily,
  mappedHarness,
  workerRole,
} from "../../src/review/roles.js";
import {
  chooseReviewer,
  independence,
  reviewerCandidates,
} from "../../src/review/select.js";
import { checkReviewRules } from "../../src/review/validate.js";
import {
  ANTHROPIC_ONLY,
  MACHINES,
  MIXED,
  OPENAI_ONLY,
  type Roles,
} from "./machines.js";

const { adapters } = resolveAdapters(undefined);

function worker(
  id: string,
  ext: EffectiveWorker["ext"] = {},
  harness: EffectiveWorker["harness"] = { type: "claude-code", model: "haiku" },
): EffectiveWorker {
  return {
    id,
    local: true,
    role: "custom",
    prompt: `You are ${id}.`,
    harness,
    secrets: [],
    mcpServers: {},
    requiredRepos: [],
    hooks: [],
    ext,
  };
}

function factory(workers: EffectiveWorker[]): EffectiveFactory {
  return {
    root: "/factory",
    name: "f",
    repositories: [],
    codeForges: [],
    workers: Object.fromEntries(workers.map((w) => [w.id, w])),
    foreman: workers[0]?.id ?? "",
    ext: {},
    loaded: {} as EffectiveFactory["loaded"],
    components: [],
  };
}

const author = (roles: Roles) => {
  const m = roles["worker"];
  if (!m) throw new Error("the machine maps no worker role");
  return {
    adapter: m.adapter,
    model: m.model,
    family: m.family ?? deriveFamily(m.adapter, m.model),
  };
};

describe("roles in the factory, models per machine", () => {
  it("reads x-role, then x-ofs.role, as one canonical role", () => {
    expect(workerRole(worker("a", { "x-role": "reviewer" }))).toBe("reviewer");
    expect(workerRole(worker("b", { "x-ofs": { role: "reviewer" } }))).toBe(
      "reviewer",
    );
    expect(workerRole(worker("c"))).toBeUndefined();
  });

  it("derives the family from the adapter, and from the provider prefix for opencode", () => {
    expect(deriveFamily("claude-code", "opus")).toBe("anthropic");
    expect(deriveFamily("codex", "gpt-6.1-sol")).toBe("openai");
    expect(deriveFamily("opencode", "openai/gpt-5.6-luna")).toBe("openai");
    expect(deriveFamily("opencode", "anthropic/claude-sonnet")).toBe(
      "anthropic",
    );
    expect(deriveFamily("gemini", "pro")).toBe("gemini");
  });

  for (const [name, roles] of Object.entries(MACHINES)) {
    it(`${name}: replaces the harness of role workers only`, () => {
      const f = factory([
        worker("foreman"),
        worker("implementer", { "x-role": "worker" }),
        worker("reviewer", { "x-role": "reviewer" }),
      ]);
      const { effective, diagnostics } = applyRoles(f, roles, adapters);
      expect(diagnostics).toEqual([]);
      expect(effective.workers["foreman"]?.harness).toEqual({
        type: "claude-code",
        model: "haiku",
      });
      expect(effective.workers["implementer"]?.harness).toEqual({
        type: roles["worker"]?.adapter,
        model: roles["worker"]?.model,
      });
      expect(effective.workers["reviewer"]?.harness).toEqual({
        type: roles["reviewer"]?.adapter,
        model: roles["reviewer"]?.model,
      });
      // The input is not changed.
      expect(f.workers["implementer"]?.harness.model).toBe("haiku");
    });
  }

  it("keeps the reasoning level when the mapped adapter supports it, and the mapping can set one", () => {
    const w = worker(
      "implementer",
      { "x-role": "worker" },
      { type: "claude-code", model: "haiku", reasoningLevel: "high" },
    );
    expect(
      mappedHarness(w, { adapter: "codex", model: "gpt-6.1-sol" }, adapters),
    ).toEqual({ type: "codex", model: "gpt-6.1-sol", reasoningLevel: "high" });
    const noReasoning = {
      ...adapters,
      plain: {
        ...(adapters["codex"] as NonNullable<(typeof adapters)["codex"]>),
        capabilities: {
          ...adapters["codex"]!.capabilities,
          reasoningLevel: false,
        },
      },
    };
    expect(
      mappedHarness(w, { adapter: "plain", model: "m" }, noReasoning),
    ).toEqual({ type: "plain", model: "m" });
    expect(
      mappedHarness(
        w,
        { adapter: "codex", model: "m", reasoningLevel: "low" },
        adapters,
      ).reasoningLevel,
    ).toBe("low");
  });
});

describe("roles in the factory, models per machine", () => {
  it("reports a role this machine does not map, naming the role, the worker and the config key", () => {
    const f = factory([
      worker("foreman"),
      worker("reviewer", { "x-role": "reviewer" }),
    ]);
    const { diagnostics } = applyRoles(
      f,
      { worker: ANTHROPIC_ONLY["worker"]! },
      adapters,
    );
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "roles/unmapped",
        severity: "error",
        file: "workers/reviewer/worker.md",
        pointer: "/x-role",
      }),
    ]);
    expect(diagnostics[0]?.message).toContain("role `reviewer`");
    expect(diagnostics[0]?.message).toContain("Worker `reviewer`");
    expect(diagnostics[0]?.message).toContain("roles.reviewer");
  });

  it("reports an unknown adapter in a mapping, its escalation or a candidate", () => {
    const f = factory([worker("reviewer", { "x-role": "reviewer" })]);
    const { diagnostics } = applyRoles(
      f,
      {
        reviewer: {
          adapter: "claude-code",
          model: "sonnet",
          escalation: { adapter: "nope", model: "x" },
          candidates: [{ adapter: "gone", model: "y" }],
        },
      },
      adapters,
    );
    expect(
      diagnostics.map((d) => [
        d.code,
        d.message.match(/`(roles\.[^`]+)`/)?.[1],
      ]),
    ).toEqual([
      ["roles/unknown-adapter", "roles.reviewer.escalation.adapter"],
      ["roles/unknown-adapter", "roles.reviewer.candidates[0].adapter"],
    ]);
  });

  it("warns when roles are declared on some workers but not on all, naming them and what they run on", () => {
    const foreman = worker(
      "foreman",
      {},
      { type: "claude-code", model: "sonnet" },
    );
    const mixed = checkReviewRules(
      factory([
        foreman,
        worker("implementer", { "x-role": "worker" }),
        worker("reviewer", { "x-ofs": { role: "reviewer" } }),
      ]),
    );
    expect(mixed).toEqual([
      expect.objectContaining({
        code: "roles/partial",
        severity: "warning",
        file: "factory.yaml",
        pointer: "/workerDefaults",
      }),
    ]);
    expect(mixed[0]?.message).toContain("1 of 3 workers declare no role");
    expect(mixed[0]?.message).toContain("foreman on claude-code/sonnet");
    expect(mixed[0]?.message).toContain(
      "With a role: implementer (worker), reviewer (reviewer)",
    );
  });

  it("no warning when every worker has a role, and none when no worker has one", () => {
    const all = [
      worker("foreman", { "x-role": "foreman" }),
      worker("implementer", { "x-role": "worker" }),
      worker("reviewer", { "x-role": "reviewer" }),
    ];
    expect(checkReviewRules(factory(all))).toEqual([]);
    expect(
      checkReviewRules(
        factory([worker("foreman"), worker("implementer"), worker("reviewer")]),
      ),
    ).toEqual([]);
  });

  it("accepts the roles section in the machine config and refuses a bad one", () => {
    expect(parseConfig({ roles: MIXED }).roles).toEqual(MIXED);
    expect(() =>
      parseConfig({ roles: { reviewer: { adapter: "claude-code" } } }),
    ).toThrow(/roles\.reviewer\.model/);
    expect(() =>
      parseConfig({
        roles: {
          reviewer: { adapter: "claude-code", model: "m", colour: "x" },
        },
      }),
    ).toThrow(/roles\.reviewer/);
    expect(() =>
      parseConfig({
        roles: { "bad role": { adapter: "claude-code", model: "m" } },
      }),
    ).toThrow(/roles\.bad role: Invalid key/);
  });
});

describe("the most independent reviewer available", () => {
  it("anthropic-only: a different model of the same family", () => {
    const choice = chooseReviewer(
      reviewerCandidates(
        ANTHROPIC_ONLY["reviewer"],
        { type: "x", model: "x" },
        "medium",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(choice).toMatchObject({
      candidate: { adapter: "claude-code", model: "sonnet", escalated: false },
      independence: "different-model",
    });
  });

  it("openai-only: a different model of the same family", () => {
    const choice = chooseReviewer(
      reviewerCandidates(
        OPENAI_ONLY["reviewer"],
        { type: "x", model: "x" },
        "medium",
      ),
      author(OPENAI_ONLY),
    );
    expect(choice).toMatchObject({
      candidate: { adapter: "codex", model: "gpt-5.6-luna" },
      independence: "different-model",
    });
  });

  it("mixed: a different family wins over the first listed", () => {
    const choice = chooseReviewer(
      reviewerCandidates(
        MIXED["reviewer"],
        { type: "x", model: "x" },
        "medium",
      ),
      author(MIXED),
    );
    expect(choice).toMatchObject({
      candidate: { adapter: "codex", model: "gpt-6.1-sol", family: "openai" },
      independence: "different-family",
    });
  });

  it("falls back from family to model to the same model in a new session", () => {
    const a = { adapter: "claude-code", model: "opus", family: "anthropic" };
    expect(
      independence({ adapter: "codex", model: "opus", family: "openai" }, a),
    ).toBe("different-family");
    expect(
      independence(
        { adapter: "claude-code", model: "sonnet", family: "anthropic" },
        a,
      ),
    ).toBe("different-model");
    expect(
      independence(
        { adapter: "claude-code", model: "opus", family: "anthropic" },
        a,
      ),
    ).toBe("same-model-new-session");
    // The same model through opencode's provider/model id is the same model.
    expect(
      independence(
        { adapter: "opencode", model: "anthropic/opus", family: "anthropic" },
        a,
      ),
    ).toBe("same-model-new-session");
    // Only the author's own model on this machine: the same model, new session.
    const same = chooseReviewer(
      reviewerCandidates(
        { adapter: "claude-code", model: "opus" },
        { type: "x", model: "x" },
        "medium",
      ),
      a,
    );
    expect(same.independence).toBe("same-model-new-session");
  });

  it("breaks ties by the order listed", () => {
    const mapping = {
      adapter: "codex",
      model: "gpt-a",
      candidates: [
        { adapter: "codex", model: "gpt-b" },
        { adapter: "opencode", model: "google/g" },
      ],
    };
    const choice = chooseReviewer(
      reviewerCandidates(mapping, { type: "x", model: "x" }, "medium"),
      author(MIXED),
    );
    expect(choice).toMatchObject({
      candidate: { model: "gpt-a" },
      independence: "different-family",
    });
  });

  it("a family override changes the outcome", () => {
    // An opencode model routed to Anthropic but declared as another family on this machine.
    const mapping = {
      adapter: "claude-code",
      model: "sonnet",
      candidates: [
        {
          adapter: "opencode",
          model: "proxy/sonnet-mirror",
          family: "anthropic",
        },
      ],
    };
    const plain = chooseReviewer(
      reviewerCandidates(mapping, { type: "x", model: "x" }, "medium"),
      author(MIXED),
    );
    expect(plain).toMatchObject({
      candidate: { model: "sonnet" },
      independence: "different-model",
    });
    const declared = {
      ...mapping,
      candidates: [
        {
          adapter: "opencode",
          model: "proxy/sonnet-mirror",
          family: "example-provider",
        },
      ],
    };
    expect(
      chooseReviewer(
        reviewerCandidates(declared, { type: "x", model: "x" }, "medium"),
        author(MIXED),
      ),
    ).toMatchObject({
      candidate: { model: "proxy/sonnet-mirror" },
      independence: "different-family",
    });
  });
});

describe("the most independent reviewer available", () => {
  it("high risk uses the escalation model, and says so when there is none", () => {
    const high = chooseReviewer(
      reviewerCandidates(
        ANTHROPIC_ONLY["reviewer"],
        { type: "x", model: "x" },
        "high",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(high).toMatchObject({
      candidate: {
        adapter: "claude-code",
        model: "claude-fable-5",
        escalated: true,
        escalationMissing: false,
      },
      independence: "different-model",
    });
    const none = chooseReviewer(
      reviewerCandidates(
        { adapter: "claude-code", model: "sonnet" },
        { type: "x", model: "x" },
        "high",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(none).toMatchObject({
      candidate: { model: "sonnet", escalated: false, escalationMissing: true },
    });
    // Mixed: at high risk an escalation model reviews. The codex candidate has none, so the role's own does.
    const mixed = chooseReviewer(
      reviewerCandidates(MIXED["reviewer"], { type: "x", model: "x" }, "high"),
      author(MIXED),
    );
    expect(mixed).toMatchObject({
      candidate: {
        adapter: "claude-code",
        model: "claude-fable-5",
        escalated: true,
        escalationMissing: false,
      },
      independence: "different-model",
    });
    // With an escalation model on the candidate too, the most independent escalation model wins.
    const both: RoleMapping = {
      ...MIXED.reviewer,
      candidates: [
        {
          adapter: "codex",
          model: "gpt-5.6-luna",
          escalation: { model: "gpt-6.1-sol" },
        },
      ],
    };
    expect(
      chooseReviewer(
        reviewerCandidates(both, { type: "x", model: "x" }, "high"),
        author(MIXED),
      ),
    ).toMatchObject({
      candidate: { adapter: "codex", model: "gpt-6.1-sol", escalated: true },
      independence: "different-family",
    });
    // At medium the same mapping gives the candidate's standard model.
    expect(
      chooseReviewer(
        reviewerCandidates(both, { type: "x", model: "x" }, "medium"),
        author(MIXED),
      ),
    ).toMatchObject({
      candidate: {
        adapter: "codex",
        model: "gpt-5.6-luna",
        escalated: false,
        escalationMissing: false,
      },
      independence: "different-family",
    });
    // Independence describes the model that runs after the swap: escalating to the author's own model.
    const toAuthor = chooseReviewer(
      reviewerCandidates(
        {
          adapter: "claude-code",
          model: "sonnet",
          escalation: { model: "opus" },
        },
        { type: "x", model: "x" },
        "high",
      ),
      author(ANTHROPIC_ONLY),
    );
    expect(toAuthor).toMatchObject({
      candidate: { model: "opus", escalated: true },
      independence: "same-model-new-session",
    });
  });

  it("without a mapping, the review worker reviews with its own harness", () => {
    const list = reviewerCandidates(
      undefined,
      { type: "claude-code", model: "haiku", reasoningLevel: "low" },
      "high",
    );
    expect(list).toEqual([
      {
        adapter: "claude-code",
        model: "haiku",
        reasoningLevel: "low",
        family: "anthropic",
        escalated: false,
        escalationMissing: true,
      },
    ]);
  });
});
