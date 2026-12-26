/**
 * Role resolution on three machine configurations (Anthropic only, OpenAI only, mixed): the
 * role a worker declares, the harness a machine maps it to, and the checks of the mappings.
 * Reviewer selection is in select.test.ts.
 */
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
  workerRoleAdapters,
} from "../../src/review/roles.js";
import { checkReviewRules } from "../../src/review/validate.js";
import { ANTHROPIC_ONLY, MACHINES, MIXED } from "./machines.js";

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
    expect(deriveFamily("example-agent", "pro")).toBe("example-agent");
  });

  it("derives the family of antigravity from the model, since it runs those of two companies", () => {
    expect(deriveFamily("antigravity", "gemini-4-neon")).toBe("google");
    expect(deriveFamily("antigravity", "")).toBe("google");
    expect(deriveFamily("antigravity", "claude-sonnet-5-5")).toBe("anthropic");
    expect(deriveFamily("antigravity", "other-model")).toBe("antigravity");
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

  it("lists every adapter a role mapping reaches for a worker: its own, its escalation's and its candidates'", () => {
    // What the permission warning needs: `applyRoles` only puts the role's own adapter in the
    // harness, but a review stage may run on any candidate (docs/harness.md).
    const f = factory([
      worker("foreman"),
      worker("reviewer", { "x-role": "reviewer" }),
    ]);
    expect(workerRoleAdapters(f, MIXED)).toEqual({
      // `claude-code` once, although the role and its escalation both name it.
      reviewer: ["claude-code", "codex"],
    });
    // A role this machine does not map reaches no adapter of its own.
    expect(workerRoleAdapters(f, {})).toEqual({});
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
        worker("implementer", { "x-role": "implementer" }),
        worker("reviewer", { "x-role": "reviewer" }),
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
      "With a role: implementer (implementer), reviewer (reviewer)",
    );
  });

  it("no warning when every worker has a role, and none when no worker has one", () => {
    const all = [
      worker("foreman", { "x-role": "foreman" }),
      worker("implementer", { "x-role": "implementer" }),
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
