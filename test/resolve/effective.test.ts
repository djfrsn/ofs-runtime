import { afterAll, describe, expect, it } from "vitest";
import { loadFactory, validateFactory } from "../../src/load/index.js";
import { buildEffective } from "../../src/resolve/effective.js";
import type {
  EffectiveFactory,
  LeafStage,
  ScopeStage,
  Stage,
} from "../../src/model/types.js";
import { type Base, Fixture } from "../helpers/fixture.js";

const created: Fixture[] = [];
afterAll(() => created.forEach((f) => f.cleanup()));

async function effective(
  base: Base,
  mutate?: (f: Fixture) => void,
  defaultHarnessType?: string,
): Promise<EffectiveFactory> {
  const fixture = Fixture.copy(base);
  created.push(fixture);
  mutate?.(fixture);
  const result = await validateFactory(
    fixture.root,
    defaultHarnessType ? { defaultHarnessType } : {},
  );
  expect(result.diagnostics).toEqual([]);
  if (!result.effective) throw new Error("no effective factory");
  return result.effective;
}

function leafStage(stage: Stage | undefined): LeafStage {
  if (stage?.kind !== "leaf") throw new Error("not a leaf stage");
  return stage;
}

function scopeStage(stage: Stage | undefined): ScopeStage {
  if (stage?.kind !== "scope") throw new Error("not a scope stage");
  return stage;
}

describe("worker inheritance cascade (§4)", () => {
  it("model shorthand selects the default harness type and drops inherited harness settings", async () => {
    const e = await effective("full");
    expect(e.workers["foreman"]!.harness).toEqual({
      type: "claude-code",
      model: "fast-model",
    });
  });

  it("the default harness type is an option", async () => {
    const e = await effective("full", undefined, "codex");
    expect(e.workers["foreman"]!.harness).toEqual({
      type: "codex",
      model: "fast-model",
    });
    expect(e.workers["reviewer"]!.harness.type).toBe("claude-code"); // explicit in workerDefaults.harness
  });

  it("a sparse harness override merges by field; null reasoningLevel clears it", async () => {
    const e = await effective("full");
    expect(e.workers["implementer"]!.harness).toEqual({
      type: "claude-code",
      model: "impl-model",
      auth: { source: "environment" },
    });
  });

  it("null model and runner inherit; an empty map clears mcpServers", async () => {
    const e = await effective("full");
    const reviewer = e.workers["reviewer"]!;
    expect(reviewer.harness).toEqual({
      type: "claude-code",
      model: "base-model",
      reasoningLevel: "medium",
      auth: { source: "environment" },
    });
    expect(reviewer.runner).toBe("linux-small");
    expect(reviewer.mcpServers).toEqual({});
    expect(reviewer.secrets).toEqual(["NPM_TOKEN"]);
  });

  it("declared lists replace inherited ones; [] clears", async () => {
    const e = await effective("full");
    const implementer = e.workers["implementer"]!;
    expect(implementer.secrets).toEqual([]);
    expect(implementer.runner).toBe("mac-large");
    expect(implementer.mcpServers).toEqual({
      local: { command: "docs-server", args: ["--stdio"] },
    });
  });

  it("hooks: the effective worker list, then the factory-level list", async () => {
    const e = await effective("full");
    const factoryHook = {
      format: "cursor",
      repository: { owner: "fixture-org", name: "tools", codeForge: "github" },
      path: "hooks/cursor",
      strict: true,
    };
    expect(e.workers["reviewer"]!.hooks).toEqual([
      { format: "cursor", path: "/opt/hooks/default" },
      factoryHook,
    ]);
    expect(e.workers["implementer"]!.hooks).toEqual([
      {
        format: "cursor",
        repository: { owner: "fixture-org", name: "tools" },
        path: ".cursor",
        allowDeferred: true,
      },
      factoryHook,
    ]);
  });

  it("hooks: [] clears the default list but keeps the factory-level list", async () => {
    const e = await effective("full", (f) =>
      f.set("workers/reviewer/worker.md", ["hooks"], []),
    );
    expect(e.workers["reviewer"]!.hooks).toHaveLength(1);
    expect(e.workers["reviewer"]!.hooks[0]!["path"]).toBe("hooks/cursor");
  });

  it("networkPolicy: {} overrides, omitted inherits the factory policy", async () => {
    const e = await effective("full");
    expect(e.workers["implementer"]!.networkPolicy).toEqual({});
    expect(e.workers["reviewer"]!.networkPolicy).toEqual({
      allowedHosts: ["registry.npmjs.org"],
    });
  });

  it("roles, prompts, extension fields and required repositories", async () => {
    const e = await effective("full");
    expect(e.foreman).toBe("foreman");
    expect(e.workers["foreman"]!.role).toBe("foreman");
    expect(e.workers["foreman"]!.local).toBe(true);
    expect(e.workers["foreman"]!.prompt).toBe(
      "You route requests and report results.\n",
    );
    expect(e.workers["foreman"]!.ext).toEqual({ "x-team": "core" });
    expect(e.workers["implementer"]!.requiredRepos).toEqual([
      { owner: "fixture-org", name: "web", codeForge: "github" },
    ]);
  });

  it("omitted workerRole defaults to custom; workerDefaults.model gives the default harness", async () => {
    const e = await effective("minimal", (f) =>
      f.write("workers/helper/worker.md", "---\n---\nHelp.\n"),
    );
    expect(e.workers["helper"]!.role).toBe("custom");
    expect(e.workers["helper"]!.harness).toEqual({
      type: "claude-code",
      model: "base-model",
    });
    expect(e.blueprint).toBeUndefined();
  });
});

describe("factory fields", () => {
  it("copies name, repositories with effective forges, and x-* fields", async () => {
    const e = await effective("full");
    expect(e.name).toBe("full-fixture");
    expect(e.codeForges).toEqual(["github", "gitlab"]);
    expect(e.repositories).toContainEqual({
      owner: "fixture-org",
      name: "web",
      codeForge: "gitlab",
      deferred: true,
    });
    expect(Object.keys(e.ext).toSorted()).toEqual(["x-custom", "x-ofs"]);
    expect(e.components).toEqual([]);
  });
});

describe("blueprint normalisation (§5.3)", () => {
  it("normalises scopes, stages, edges and gates", async () => {
    const e = await effective("full");
    const root = e.blueprint!.root;
    expect(root.name).toBe("root");
    expect(root.worker).toBe("foreman");
    expect(root.start).toEqual([
      { to: "triage", when: "A request arrives.", ext: {} },
    ]);
    expect(Object.keys(root.stages)).toEqual([
      "triage",
      "deliver",
      "wrapup",
      "hotfix",
    ]);

    const triage = leafStage(root.stages["triage"]);
    expect(triage.kind).toBe("leaf");
    expect(triage.prompt).toBe(
      "Decide whether the request needs work.\nSay why in one sentence.\n",
    );
    expect(triage.ext).toEqual({ "x-note": "kept" });
    expect(triage.to).toEqual([
      { to: "deliver", when: "Work is needed.", ext: { "x-weight": 1 } },
      { to: "end", when: "Nothing to do.", ext: {} },
    ]);

    const deliver = scopeStage(root.stages["deliver"]);
    expect(deliver.kind).toBe("scope");
    expect(deliver.scope.worker).toBe("implementer");
    expect(deliver.scope.name).toBe("deliver");
    expect(deliver.scope.start).toEqual([{ to: "code", ext: {} }]);
    expect(deliver.to).toEqual([{ to: "wrapup", ext: {} }]);
    expect(deliver.inputs).toBe("The triage result.");

    const code = deliver.scope.stages["code"]!;
    expect(code.ext["x-ofs"]).toMatchObject({
      maxAttempts: 2,
      session: "worker",
    });

    const check = deliver.scope.stages["check"]!;
    expect(check.gates.map((g) => g.name)).toEqual([
      "signoff",
      "auto",
      "conditional",
    ]);
    expect(check.gates[0]).toEqual({
      name: "signoff",
      prompt: "Sign off on the change?",
      outputs: "'yes' or 'no'.",
      ext: { "x-ofs": { answers: ["yes", "no"] } },
    });
    expect(check.gates[2]!.when).toBe("The change is large.");

    const wrapup = root.stages["wrapup"]!;
    expect(wrapup.displayName).toBe("Wrap up");
    expect(wrapup.description).toBe("Final report.");
  });

  it("extends anywhere stops the build with extends/unresolved and no effective factory", async () => {
    const fixture = Fixture.copy("full");
    created.push(fixture);
    fixture.del("factory.yaml", ["x-ofs", "sources"]);
    fixture.set(
      "workers/reviewer/worker.md",
      ["extends"],
      "warp/core/reviewer@^1",
    );
    fixture.set("factory.yaml", ["blueprint", "stages", "hotfix"], {
      extends: "warp/core@^1",
      to: "end",
    });
    const { loaded } = await loadFactory(fixture.root);
    const built = buildEffective(loaded!);
    expect(built.effective).toBeUndefined();
    expect(built.diagnostics.map((d) => [d.code, d.file, d.pointer])).toEqual([
      ["extends/unresolved", "workers/reviewer/worker.md", "/extends"],
      [
        "extends/unresolved",
        "factory.yaml",
        "/blueprint/stages/hotfix/extends",
      ],
    ]);
  });
});
