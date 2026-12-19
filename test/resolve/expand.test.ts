/**
 * The M2 eval, expanded graphs: snapshot tests of `renderEffective` (stable JSON, no
 * absolute paths) for root `extends`, imported scopes, nested imports, every
 * customisation alone and combined, worker extension, and version selection.
 */
import { afterAll, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import type {
  EffectiveFactory,
  Json,
  JsonObject,
  LeafStage,
  ScopeStage,
} from "../../src/model/types.js";
import { renderEffective } from "../../src/resolve/render.js";
import { Fixture } from "../helpers/fixture.js";
import { writeTestRegistry } from "../helpers/registry.js";

const F = "factory.yaml";
const created: Fixture[] = [];
afterAll(() => created.forEach((f) => f.cleanup()));

/** A minimal factory (local foreman) with the test registry at `../registry`. */
function factory(
  blueprint: unknown,
  workers: Record<string, string> = {},
): Fixture {
  const f = Fixture.copy("minimal");
  created.push(f);
  writeTestRegistry(f.path("../registry"));
  f.set(F, ["x-ofs"], { sources: [{ path: "../registry" }] });
  if (blueprint !== undefined) f.set(F, ["blueprint"], blueprint);
  for (const [name, text] of Object.entries(workers))
    f.write(`workers/${name}/worker.md`, text);
  return f;
}

/** Wraps an import into a local graph: foreman -> work (the import) -> end. */
function imported(wrapper: JsonObject): JsonObject {
  return {
    worker: "foreman",
    start: { to: "work" },
    stages: { work: { extends: "warp/loop@^2", ...wrapper, to: "end" } },
  };
}

async function resolveOk(f: Fixture): Promise<EffectiveFactory> {
  const result = await validateFactory(f.root);
  expect(result.diagnostics).toEqual([]);
  if (!result.effective) throw new Error("no effective factory");
  return result.effective;
}

async function snapshot(f: Fixture): Promise<Json> {
  const e = await resolveOk(f);
  const json = renderEffective(e);
  const text = JSON.stringify(json);
  expect(text).not.toContain(f.root);
  expect(text).not.toMatch(/\/Users\/|\/home\/|\/private\/|\/tmp\/|[A-Z]:\\/);
  return json;
}

function scopeOf(e: EffectiveFactory, name: string): ScopeStage {
  const find = (
    stages: Record<string, ScopeStage | LeafStage>,
  ): ScopeStage | undefined => {
    for (const s of Object.values(stages)) {
      if (s.name === name && s.kind === "scope") return s;
      if (s.kind === "scope") {
        const inner = find(s.scope.stages);
        if (inner) return inner;
      }
    }
    return undefined;
  };
  const found = find(e.blueprint!.root.stages);
  if (!found) throw new Error(`no scope stage ${name}`);
  return found;
}

function leaf(e: EffectiveFactory, name: string): LeafStage {
  const walk = (
    stages: Record<string, ScopeStage | LeafStage>,
  ): LeafStage | undefined => {
    for (const s of Object.values(stages)) {
      if (s.name === name && s.kind === "leaf") return s;
      if (s.kind === "scope") {
        const inner = walk(s.scope.stages);
        if (inner) return inner;
      }
    }
    return undefined;
  };
  const found = walk(e.blueprint!.root.stages);
  if (!found) throw new Error(`no leaf stage ${name}`);
  return found;
}

const MAKER_LOCAL = `---
extends: warp/crew/maker@^1
---
`;

describe("shared blueprints (§5.3)", () => {
  it("root extends: the shared blueprint supplies the whole root graph", async () => {
    const f = factory({ extends: "warp/loop@^2" }).remove("workers/foreman");
    expect(await snapshot(f)).toMatchSnapshot();
    const e = await resolveOk(f);
    expect(e.foreman).toBe("warp/crew/boss");
    expect(e.workers["warp/crew/boss"]!.role).toBe("foreman");
  });

  it("root extends with staffing.foreman: a local foreman drives the root", async () => {
    const f = factory({
      extends: "warp/loop@^2",
      staffing: { foreman: "foreman" },
    });
    const e = await resolveOk(f);
    expect(e.blueprint!.root.worker).toBe("foreman");
    expect(e.foreman).toBe("foreman");
    expect(e.workers["warp/crew/boss"]).toBeUndefined();
  });

  it("an imported scope stage: the import supplies the scope worker, entry and stages; the wrapper keeps its to", async () => {
    const f = factory(imported({ description: "Imported work." }));
    expect(await snapshot(f)).toMatchSnapshot();
    const e = await resolveOk(f);
    const work = scopeOf(e, "work");
    expect(work.worker).toBe("warp/crew/boss");
    expect(work.scope.worker).toBe("warp/crew/boss");
    expect(work.importedFrom).toBeUndefined();
    expect(work.to).toEqual([{ to: "end", ext: {} }]);
    expect(Object.keys(work.scope.stages)).toEqual(["plan", "build", "check"]);
    expect(leaf(e, "plan").importedFrom).toBe("warp/loop@2.0.0");
    // A shared foreman that only drives an imported scope acts as an ordinary worker.
    expect(e.workers["warp/crew/boss"]!.role).toBe("custom");
    expect(e.foreman).toBe("foreman");
  });

  it("a nested import: a shared blueprint that imports another one", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "job" },
      stages: { job: { extends: "warp/outer@1.0.0", to: "end" } },
    });
    expect(await snapshot(f)).toMatchSnapshot();
    const e = await resolveOk(f);
    expect(scopeOf(e, "inner").scope.stages["plan"]!.importedFrom).toBe(
      "warp/loop@2.0.0",
    );
    expect(leaf(e, "prep").importedFrom).toBe("warp/outer@1.0.0");
    // The inner import's own params were applied.
    expect(leaf(e, "build").prompt).toBe(
      "Build what the plan says.\nBuild from the prepared workspace.\n",
    );
    expect(e.components.map((c) => `${c.kind} ${c.ref} ${c.version}`)).toEqual([
      "blueprint warp/loop@^2 2.0.0",
      "blueprint warp/outer@1.0.0 1.0.0",
      "worker warp/crew/boss@^1 1.0.0",
      "worker warp/crew/helper@^1 1.0.0",
      "worker warp/crew/maker@^1 1.1.0",
    ]);
  });

  it("outer customisations reach stages supplied by a nested import", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "job" },
      stages: {
        job: {
          extends: "warp/outer@1.0.0",
          params: { build: { extra: { text: "Outer wins." } } },
          to: "end",
        },
      },
    });
    const e = await resolveOk(f);
    expect(leaf(e, "build").prompt).toBe(
      "Build what the plan says.\nOuter wins.\n",
    );
  });

  it("a component whose root extends another blueprint", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "job" },
      stages: { job: { extends: "warp/rooted@^1", to: "end" } },
    });
    const e = await resolveOk(f);
    const job = scopeOf(e, "job");
    expect(Object.keys(job.scope.stages)).toEqual(["build", "check"]);
    expect(leaf(e, "check").gates.map((g) => g.name)).toEqual(["review"]);
    expect(leaf(e, "check").importedFrom).toBe("warp/loop@1.3.0");
  });

  describe("customisations", () => {
    it("params: a choice value, explicit text, cleared text, defaults elsewhere", async () => {
      const f = factory(
        imported({
          params: {
            plan: {
              depth: "deep",
              focus: { text: "Focus on tests." },
              additional_instructions: "Keep it short.",
            },
            build: { extra: { text: "" } },
          },
        }),
      );
      expect(await snapshot(f)).toMatchSnapshot();
      const e = await resolveOk(f);
      expect(leaf(e, "plan").prompt).toBe(
        "Write a plan for the request.\n\nFocus on tests.\n\n- Every step with its risks.\n\nKeep it short.\n",
      );
      expect(leaf(e, "build").prompt).toBe("Build what the plan says.\n");
    });

    it("params omitted: every imported prompt is rendered with its defaults and no tags remain", async () => {
      const e = await resolveOk(factory(imported({})));
      expect(leaf(e, "plan").prompt).toBe(
        "Write a plan for the request.\n\nConcentrate on the files that change.\n\n- One line per step.\n",
      );
      for (const name of ["plan", "build", "check"])
        expect(leaf(e, name).prompt).not.toMatch(
          /^\s*<\/?(slot|choice|when|default)\b/m,
        );
    });

    it("staffing: one stage, and staffing.foreman for the scope worker", async () => {
      const f = factory(
        imported({ staffing: { check: "checker", foreman: "lead" } }),
        {
          checker: "---\ndescription: Checks.\n---\nYou check.\n",
          lead: "---\ndescription: Leads the import.\n---\nYou lead.\n",
        },
      );
      expect(await snapshot(f)).toMatchSnapshot();
      const e = await resolveOk(f);
      expect(scopeOf(e, "work").worker).toBe("lead");
      expect(scopeOf(e, "work").scope.worker).toBe("lead");
      expect(leaf(e, "check").worker).toBe("checker");
      expect(leaf(e, "plan").worker).toBe("warp/crew/maker");
    });

    it("staffing with a shared worker reference", async () => {
      const e = await resolveOk(
        factory(imported({ staffing: { check: "warp/crew/helper@1.0.0" } })),
      );
      expect(leaf(e, "check").worker).toBe("warp/crew/helper");
      expect(e.workers["warp/crew/helper"]!.local).toBe(false);
    });

    it("workers: replaces a shared worker throughout the import with a local extension", async () => {
      const f = factory(imported({ workers: { "warp/crew/maker": "maker" } }), {
        maker: MAKER_LOCAL,
      });
      expect(await snapshot(f)).toMatchSnapshot();
      const e = await resolveOk(f);
      for (const name of ["plan", "build", "check"])
        expect(leaf(e, name).worker).toBe("maker");
      expect(e.workers["warp/crew/maker"]).toBeUndefined();
    });

    it("staffing applies before workers replacement", async () => {
      const f = factory(
        imported({
          staffing: { check: "warp/crew/helper@^1" },
          workers: { "warp/crew/helper": "helper" },
        }),
        { helper: "---\nextends: warp/crew/helper@^1\n---\n" },
      );
      const e = await resolveOk(f);
      expect(leaf(e, "check").worker).toBe("helper");
      expect(leaf(e, "build").worker).toBe("warp/crew/maker");
    });

    it("gateOverrides: patch, unconditional, remove and add", async () => {
      const f = factory(
        imported({
          gateOverrides: {
            build: { approve: { when: "" } },
            check: {
              qa: null,
              signoff: {
                when: "The change touches billing.",
                prompt: "Sign off?",
                outputs: "yes or no",
              },
            },
            plan: {
              scope: { prompt: "Is the scope right?", outputs: "yes or no" },
            },
          },
        }),
      );
      expect(await snapshot(f)).toMatchSnapshot();
      const e = await resolveOk(f);
      expect(leaf(e, "build").gates).toEqual([
        {
          name: "approve",
          prompt: "Approve the big change?",
          outputs: "yes or no",
          ext: {},
        },
      ]);
      expect(leaf(e, "check").gates).toEqual([
        {
          name: "signoff",
          when: "The change touches billing.",
          prompt: "Sign off?",
          outputs: "yes or no",
          ext: {},
        },
      ]);
      expect(leaf(e, "plan").gates.map((g) => g.name)).toEqual(["scope"]);
    });

    it("gateOverrides: patch prompt and outputs only", async () => {
      const e = await resolveOk(
        factory(
          imported({
            gateOverrides: {
              build: { approve: { prompt: "Approve?", outputs: "y/n" } },
            },
          }),
        ),
      );
      expect(leaf(e, "build").gates).toEqual([
        {
          name: "approve",
          when: "The change is big.",
          prompt: "Approve?",
          outputs: "y/n",
          ext: {},
        },
      ]);
    });

    it("all customisations combined", async () => {
      const f = factory(
        imported({
          params: { plan: { depth: "deep" } },
          staffing: { foreman: "lead", check: "warp/crew/maker@^1" },
          workers: { "warp/crew/maker": "maker" },
          gateOverrides: { check: { qa: { when: "Always on Fridays." } } },
        }),
        {
          maker: MAKER_LOCAL,
          lead: "---\ndescription: Leads.\n---\nYou lead.\n",
        },
      );
      expect(await snapshot(f)).toMatchSnapshot();
    });
  });
});

describe("shared workers (§5.2)", () => {
  const extending = `---
extends: warp/crew/maker@^1
description: The local maker.
params:
  style: fancy
  checklist:
    text: Lint first.
  additional_instructions: Overridden by the body.
harness:
  reasoningLevel: high
secrets: [LOCAL_TOKEN]
---
Use the project's conventions.
`;

  it("extension: params, body into additional_instructions (body wins), harness merges by field, no access inherited", async () => {
    const f = factory(undefined, { maker: extending });
    expect(await snapshot(f)).toMatchSnapshot();
    const w = (await resolveOk(f)).workers["maker"]!;
    expect(w.local).toBe(true);
    expect(w.sharedBase).toBe("warp/crew/maker@1.1.0");
    expect(w.role).toBe("custom");
    expect(w.prompt).toBe(
      "You build things.\n\nReport with flourish.\n\nLint first.\n\nUse the project's conventions.\n",
    );
    // The base's harness.auth, mcpServers and hooks grant access, so they are not inherited (§4.1).
    expect(w.harness).toEqual({
      type: "claude-code",
      model: "maker-model",
      reasoningLevel: "high",
    });
    expect(w.mcpServers).toEqual({});
    expect(w.secrets).toEqual(["LOCAL_TOKEN"]);
    expect(w.hooks).toEqual([]);
    expect(w.description).toBe("The local maker.");
  });

  it("a changed harness type discards the base harness settings", async () => {
    const f = factory(undefined, {
      maker: "---\nextends: warp/crew/maker@^1\nharness:\n  type: codex\n---\n",
    });
    const w = (await resolveOk(f)).workers["maker"]!;
    expect(w.harness).toEqual({ type: "codex", model: "base-model" });
  });

  it("model replaces the base harness", async () => {
    const f = factory(undefined, {
      maker: "---\nextends: warp/crew/maker@^1\nmodel: local-model\n---\n",
    });
    expect((await resolveOk(f)).workers["maker"]!.harness).toEqual({
      type: "claude-code",
      model: "local-model",
    });
  });

  it("harness replaces the base model selection", async () => {
    const f = factory(undefined, {
      helper:
        "---\nextends: warp/crew/helper@^1\nharness:\n  reasoningLevel: low\n---\n",
    });
    expect((await resolveOk(f)).workers["helper"]!.harness).toEqual({
      type: "claude-code",
      model: "base-model",
      reasoningLevel: "low",
    });
  });

  it("without local settings the base supplies the model and the role; workerRole: null resets it", async () => {
    const f = factory(undefined, {
      boss: "---\nextends: warp/crew/boss@^1\n---\n",
      helper: "---\nextends: warp/crew/helper@^1\nworkerRole: null\n---\n",
    }).remove("workers/foreman");
    const e = await resolveOk(f);
    expect(e.workers["boss"]!.role).toBe("foreman");
    expect(e.workers["boss"]!.harness).toEqual({
      type: "claude-code",
      model: "boss-model",
    });
    expect(e.workers["boss"]!.prompt).toBe("You drive the loop.\n");
    expect(e.workers["helper"]!.role).toBe("custom");
  });

  it("access comes from the consuming factory: workerDefaults apply, the base adds nothing", async () => {
    const f = factory(undefined, { maker: MAKER_LOCAL });
    f.set(F, ["workerDefaults", "secrets"], ["FACTORY_TOKEN"]).set(
      F,
      ["workerDefaults", "mcpServers"],
      { docs: { url: "https://docs.example.com/mcp" } },
    );
    const w = (await resolveOk(f)).workers["maker"]!;
    expect(w.secrets).toEqual(["FACTORY_TOKEN"]);
    expect(w.mcpServers).toEqual({
      docs: { url: "https://docs.example.com/mcp" },
    });
    expect(w.harness.auth).toBeUndefined();
  });

  it("a local extension of a shared foreman that replaces it inside an import is an ordinary worker there", async () => {
    const f = factory(imported({ workers: { "warp/crew/boss": "lead" } }), {
      lead: "---\nextends: warp/crew/boss@^1\n---\n",
    });
    const e = await resolveOk(f);
    expect(scopeOf(e, "work").worker).toBe("lead");
    expect(e.workers["lead"]!.role).toBe("custom");
    expect(e.foreman).toBe("foreman");
  });

  it("a blueprint may staff a shared worker directly (versionless id, local: false)", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "make" },
      stages: {
        make: { worker: "warp/crew/maker@^1", prompt: "Make it.", to: "end" },
      },
    });
    expect(await snapshot(f)).toMatchSnapshot();
    const e = await resolveOk(f);
    expect(e.workers["warp/crew/maker"]!.local).toBe(false);
    expect(e.workers["warp/crew/maker"]!.prompt).toBe(
      "You build things.\n\nReport plainly.\n\n- Run the tests.\n",
    );
  });
});

describe("version selection (§4.1)", () => {
  const cases: [string, string][] = [
    ["warp/loop@2.0.0", "2.0.0"],
    ["warp/loop@^2", "2.0.0"],
    ["warp/loop@latest", "2.0.0"],
    ["warp/loop@^1", "1.3.0"],
    ["warp/loop@~1.3", "1.3.0"],
    ["warp/loop@>=1 <3", "2.0.0"],
  ];
  for (const [ref, version] of cases) {
    it(`${ref} selects ${version}`, async () => {
      const f = factory({
        worker: "foreman",
        start: { to: "work" },
        stages: { work: { extends: ref, to: "end" } },
      });
      const e = await resolveOk(f);
      expect(renderEffective(e, { prompts: false })).toMatchSnapshot();
      expect(e.components.find((c) => c.kind === "blueprint")).toEqual({
        kind: "blueprint",
        ref,
        version,
        source: "path:../registry",
      });
      expect(Object.keys(scopeOf(e, "work").scope.stages)).toEqual(
        version === "2.0.0" ? ["plan", "build", "check"] : ["build", "check"],
      );
    });
  }

  it("the maintenance line of a worker", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "make" },
      stages: {
        make: { worker: "warp/crew/maker@^0.9", prompt: "Make it.", to: "end" },
      },
    });
    const e = await resolveOk(f);
    expect(renderEffective(e, { prompts: false })).toMatchSnapshot();
    expect(e.workers["warp/crew/maker"]!.sharedBase).toBe(
      "warp/crew/maker@0.9.0",
    );
    expect(e.workers["warp/crew/maker"]!.harness.model).toBe("old-maker-model");
  });

  it("the first source that holds a component wins; versions are not merged", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "work" },
      stages: { work: { extends: "warp/loop@latest", to: "end" } },
    });
    writeTestRegistry(f.path("../second"));
    f.write(
      "../first/blueprints/loop/blueprint.yaml",
      'version: "0.1.0"\nblueprint:\n  worker: warp/crew/boss@^1\n  start:\n    to: only\n  stages:\n    only:\n      worker: warp/crew/maker@^1\n      prompt: Only stage.\n      to: end\n',
    );
    f.set(F, ["x-ofs"], {
      sources: [{ path: "../first" }, { path: "../second" }],
    });
    const e = await resolveOk(f);
    expect(e.components.find((c) => c.kind === "blueprint")).toEqual({
      kind: "blueprint",
      ref: "warp/loop@latest",
      version: "0.1.0",
      source: "path:../first",
    });
    // The worker is not in ../first, so the second source supplies it.
    expect(
      e.components.find((c) => c.ref === "warp/crew/maker@^1")?.source,
    ).toBe("path:../second");
  });

  it("stage references of automations, scorers and suites are checked against imported stages", async () => {
    const f = factory(imported({}));
    f.write(
      "automations/nightly/automation.md",
      '---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 3 * * *"\nstage: check\n---\nRun the nightly check.\n',
    );
    await resolveOk(f);
    f.set("automations/nightly/automation.md", ["stage"], "deploy");
    const { diagnostics } = await validateFactory(f.root);
    expect(diagnostics.map((d) => [d.code, d.file])).toEqual([
      ["automations/unknown-stage", "automations/nightly/automation.md"],
    ]);
  });

  it("caller sources come after the factory sources", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "work" },
      stages: { work: { extends: "warp/loop@^2", to: "end" } },
    });
    f.del(F, ["x-ofs"]);
    const result = await validateFactory(f.root, {
      sources: [{ path: f.path("../registry") }],
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.effective!.components[0]!.source).toBe("path:registry");
  });
});
