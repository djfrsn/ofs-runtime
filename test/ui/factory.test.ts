/**
 * The factory map's routes over the fixture home: the blueprint as the runtime resolves it (stages,
 * nested scopes, transitions, gates, checks, visit limits, the adapter and model after the
 * machine's role mapping), what `extends` resolved to, whether this machine can run the factory,
 * the live layer, and a factory that does not validate showing its diagnostics instead.
 */
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Json, JsonObject } from "../../src/model/types.js";
import type { RegisteredFactory } from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import type {
  FactoryLiveResponse,
  FactoryMapResponse,
  MapStageView,
} from "../../src/ui/server/api-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  startUiServer,
  PAGE_ROOT,
  type Fixture,
  type Running,
  idOf,
  objectOf,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const ids = () => fixture.manifest.factories;
const map = (id: string) =>
  json<FactoryMapResponse>(port, `/api/factory/${id}`);
const stageOf = (m: FactoryMapResponse, name: string): MapStageView => {
  const stage = m.blueprint?.stages.find((s) => s.name === name);
  if (!stage) throw new Error(`no stage ${name} in ${m.factory.name}`);
  return stage;
};

/** The registry entry of a factory of the fixture home. */
function entryOf(name: string): RegisteredFactory {
  const entry = ui.home.registered().find((f) => f.name === name);
  if (!entry) throw new Error(`no factory ${name}`);
  return entry;
}

/**
 * Runs `body` with `file` replaced, then puts the file back byte for byte, whether `body` passed
 * or threw. The map reads the factory's files on every request, so the next test sees the original.
 */
async function withFile<T>(
  file: string,
  replacement: string,
  body: () => Promise<T>,
): Promise<T> {
  const before = readFileSync(file);
  writeFileSync(file, replacement);
  try {
    return await body();
  } finally {
    writeFileSync(file, before);
  }
}

/** Runs `body` with the factory's `factory.yaml` changed by `change`. */
function withFactoryYaml<T>(
  name: string,
  change: (data: JsonObject) => void,
  body: () => Promise<T>,
): Promise<T> {
  const file = join(entryOf(name).path, "factory.yaml");
  const parsed: Json = parse(readFileSync(file, "utf8"));
  const data = objectOf(parsed, file);
  change(data);
  return withFile(file, stringify(data), body);
}

describe("GET /api/factory/<id>", () => {
  it("gives the blueprint of a flat factory: stages, transitions with their conditions, gates and checks", async () => {
    const m = await map(ids().storefront.id);
    expect(m.factory.name).toBe("storefront");
    expect(m.factory.repositories).toEqual(["example-org/storefront"]);
    expect(m.factories.map((f) => f.name)).toEqual([
      "storefront",
      "docs-site",
      "release-train",
    ]);
    expect(m.blueprint?.scopes.map((s) => [s.name, s.worker, s.depth])).toEqual(
      [["root", "foreman", 0]],
    );
    expect(m.blueprint?.stages.map((s) => s.name)).toEqual([
      "plan",
      "implement",
      "report",
    ]);
    expect(m.blueprint?.scopes[0]?.start).toEqual([{ to: "plan" }]);

    const implement = stageOf(m, "implement");
    expect(implement.worker).toBe("implementer");
    expect(implement.adapter).toBe("claude-code");
    expect(implement.model).toBe("fixture-model");
    // Its worker drives no scope, so the foreman opens a child run for it.
    expect(implement.session).toBe("child");
    expect(implement.conversation).toBe("worker");
    expect(implement.maxAttempts).toBe(2);
    expect(implement.maxVisits).toBe(5); // the runtime's default; the factory sets none
    expect(implement.checks).toEqual([
      { name: "change-file", run: "test -f change.txt", timeoutSeconds: 600 },
    ]);
    expect(implement.outputSchema).toMatchObject({
      type: "object",
      required: ["summary"],
    });
    expect(implement.gates).toEqual([
      {
        name: "ship",
        opens: "always",
        prompt: "Ship this change to the storefront?",
        outputs: "approve or reject",
        answers: ["approve", "reject"],
        picksRoute: true,
      },
    ]);
    // The loop back to plan is a transition like any other; the map draws it as a back edge.
    expect(implement.to).toEqual([
      { to: "plan", when: "A person rejected the change at the ship gate." },
      { to: "report", when: "A person approved the change." },
    ]);
    expect(stageOf(m, "report").to).toEqual([{ to: "end" }]);
    // `report` runs on the foreman, which drives the root scope: no child run.
    expect(stageOf(m, "report").session).toBe("inline");
    expect(implement.prompt).toContain("Make the change");
  });

  it("shows the adapter and model of a role worker after the machine maps the role, and the review and proof settings", async () => {
    const m = await map(ids().docs.id);
    const review = stageOf(m, "review");
    // `reviewer` is mapped to codex/fixture-reviewer by the fixture's machine config.
    expect(review.adapter).toBe("codex");
    expect(review.model).toBe("fixture-reviewer");
    expect(review.review).toEqual({ maxDiffBytes: 60000 });
    // A review stage always runs in a fresh conversation.
    expect(review.conversation).toBe("fresh");
    const plan = stageOf(m, "plan");
    expect(plan.proofPlan).toEqual({
      gate: "approve-plan",
      approve: ["approve"],
    });
    expect(stageOf(m, "implement").collectsEvidence).toBe(true);
    // `worker` is mapped to fixture-author on this machine.
    expect(stageOf(m, "implement").model).toBe("fixture-author");

    // Who reviews is not one model: the review policy picks a candidate for each task, and the
    // candidates come in the order it ranks them on this machine (the mapping, then its list).
    expect(review.reviewers?.role).toBe("reviewer");
    expect(review.reviewers?.candidates).toEqual([
      { adapter: "codex", model: "fixture-reviewer", family: "openai" },
      {
        adapter: "claude-code",
        model: "fixture-second-reviewer",
        family: "anthropic",
      },
    ]);
    // No candidate names an escalation model on this machine.
    expect(review.reviewers?.escalation).toBeUndefined();
    expect(review.reviewers?.escalationMissing).toBe(true);
    expect(review.reviewers?.unmapped).toBeUndefined();
    // A stage that is no review has no such plan.
    expect(stageOf(m, "implement").reviewers).toBeUndefined();

    const workers = new Map(m.workers.map((w) => [w.id, w]));
    expect(workers.get("reviewer")).toMatchObject({
      declaredRole: "reviewer",
      roleMapped: true,
      adapter: "codex",
      model: "fixture-reviewer",
      local: true,
    });
    // The worker that runs the review stage carries the same plan, so the list says it too.
    expect(workers.get("reviewer")?.reviewers?.candidates).toEqual(
      review.reviewers?.candidates,
    );
    expect(workers.get("planner")?.reviewers).toBeUndefined();
    expect(workers.get("foreman")).toMatchObject({
      role: "foreman",
      runs: ["the blueprint"],
    });
    expect(workers.get("planner")?.runs).toEqual(["plan"]);
    expect(workers.get("planner")?.declaredRole).toBeUndefined();
  });
});

describe("GET /api/factory/<id>", () => {
  it("gives nested scopes, the gates a command opens, per-stage visit limits and what `extends` resolved to", async () => {
    const m = await map(ids().release.id);
    expect(m.blueprint?.scopes.map((s) => [s.name, s.worker, s.depth])).toEqual(
      [
        ["root", "foreman", 0],
        ["build", "builder", 1],
      ],
    );
    expect(m.blueprint?.scopes[1]?.stages).toEqual(["compile", "verify"]);
    expect(m.blueprint?.scopes[0]?.start).toEqual([
      { to: "triage", when: "The request asks for a change to the platform." },
      { to: "answer", when: "The request is a question and needs no change." },
    ]);
    const build = stageOf(m, "build");
    expect(build.kind).toBe("scope");
    expect(build.prompt).toBe("");
    expect(stageOf(m, "compile").scope).toBe("build");
    // compile runs on the worker that drives the scope; verify does not.
    expect(stageOf(m, "compile").session).toBe("inline");
    expect(stageOf(m, "verify").session).toBe("child");
    expect(stageOf(m, "verify").conversation).toBe("fresh");
    expect(stageOf(m, "compile").maxVisits).toBe(4);
    expect(stageOf(m, "triage").maxVisits).toBe(3);
    // The factory's own default, not the runtime's 5.
    expect(stageOf(m, "announce").maxVisits).toBe(4);
    expect(stageOf(m, "compile").checks).toEqual([
      { name: "build", run: "test -f build.ok", timeoutSeconds: 300 },
    ]);

    // Three kinds of gate: always, by the scope worker's judgement, and by a command.
    expect(stageOf(m, "clarify").gates[0]).toMatchObject({
      name: "detail",
      opens: "always",
    });
    expect(stageOf(m, "verify").gates[0]).toMatchObject({
      name: "waiver",
      opens: "when",
      when: "A criterion failed and the release still has to go out today.",
    });
    expect(stageOf(m, "release").gates[0]).toMatchObject({
      name: "cut",
      opens: "openIf",
      openIf: "test -f build.ok",
      answers: ["release", "hold"],
    });

    expect(m.components).toEqual([
      {
        kind: "worker",
        ref: "warp/core/triage@^1",
        version: "1.0.0",
        source: "path:../../components",
      },
    ]);
    const triager = m.workers.find((w) => w.id === "triager");
    expect(triager?.sharedBase).toBe("warp/core/triage@1.0.0");
    expect(triager?.runs).toEqual(["triage"]);
    expect(m.workers.find((w) => w.id === "builder")?.runs).toEqual([
      "scope build",
      "compile",
    ]);
  });

  it("gives the permission policy its agents run under, rule by rule, with the layer each rule came from", async () => {
    const plain = await map(ids().storefront.id);
    // The runtime's own policy, nothing on top of it: deny by default, every rule from the runtime.
    expect(plain.permissions.default).toBe("deny");
    expect(plain.permissions.rules.length).toBeGreaterThanOrEqual(8);
    expect(new Set(plain.permissions.rules.map((r) => r.from))).toEqual(
      new Set(["runtime"]),
    );
    expect(plain.permissions.machineReplaced).toBe(false);
    expect(plain.permissions.factoryReplaced).toBe(false);
    expect(plain.permissions.rules[0]).toEqual({
      action: "allow",
      from: "runtime",
      kinds: ["read", "search"],
      location: "inside",
      reason: "read inside the workspace",
    });
    expect(
      plain.permissions.rules.some(
        (r) =>
          r.action === "deny" &&
          (r.commands ?? []).some((c) => c.includes("push")),
      ),
    ).toBe(true);

    // release-train adds one rule of its own: it comes last and is marked as the factory's.
    const withOverride = await map(ids().release.id);
    expect(withOverride.permissions.rules).toHaveLength(
      plain.permissions.rules.length + 1,
    );
    const last = withOverride.permissions.rules.at(-1);
    expect(last).toEqual({
      action: "deny",
      from: "factory",
      kinds: ["execute"],
      commands: ["\\bnpm\\b[^;&|\\n]*\\bpublish\\b"],
      reason: "publishing a package is a person’s decision, not an agent’s",
    });
    expect(
      withOverride.permissions.rules
        .slice(0, -1)
        .every((r) => r.from === "runtime"),
    ).toBe(true);
    expect(withOverride.permissions.factoryReplaced).toBe(false);
    // The policy is the factory's, so it is sent once and not copied onto every stage.
    expect(JSON.stringify(withOverride.blueprint)).not.toContain("publish\\b");
  });

  it("says this machine can run the factory, with nothing missing", async () => {
    for (const factory of [ids().storefront, ids().docs, ids().release]) {
      const m = await map(factory.id);
      expect(m.readiness, factory.name).toEqual({
        canRun: true,
        unmappedRoles: [],
        missingAdapters: [],
        missingCheckouts: [],
        other: [],
      });
      expect(m.readiness.renamed, factory.name).toBeUndefined();
      expect(
        m.diagnostics.filter((d) => d.severity === "error"),
        factory.name,
      ).toEqual([]);
    }
  });

  it("refuses an unknown factory", async () => {
    expect((await http(port, "/api/factory/nope-00000000")).status).toBe(404);
    expect((await http(port, "/api/factory/nope-00000000/live")).status).toBe(
      404,
    );
  });

  it("never sends a path of this machine", async () => {
    for (const factory of [ids().storefront, ids().docs, ids().release]) {
      const body = (await http(port, `/api/factory/${factory.id}`)).body;
      expect(body, factory.name).not.toContain(fixture.dir);
      expect(body, factory.name).not.toMatch(
        /"\/(Users|home|private|tmp|var)\//,
      );
    }
  });
});

/**
 * Everything a run refuses on has to make the map say this machine cannot run the factory. Each of
 * these changes one file of the fixture home and puts it back, so the tests stay independent.
 */
describe("readiness refuses what a run refuses", () => {
  it("says the checkout is gone when the folder the machine config maps is not there", async () => {
    // A run refuses before it touches anything when a mapped checkout has disappeared.
    const checkout = join(fixture.dir, "fx", "repos", "platform");
    const away = `${checkout}.away`;
    renameSync(checkout, away);
    try {
      const m = await map(ids().release.id);
      expect(m.readiness.canRun).toBe(false);
      expect(m.readiness.missingCheckouts).toEqual([
        {
          repository: "example-org/platform",
          reason: "gone",
          command: "ofs checkout example-org/platform <directory>",
        },
      ]);
      // The blueprint is still drawn: the files are fine, the machine is not.
      expect(m.blueprint?.stages.length).toBeGreaterThan(0);
      // The directory itself is this machine's business and is never sent.
      expect(JSON.stringify(m)).not.toMatch(
        /"\/(Users|home|private|tmp|var)\//,
      );
    } finally {
      renameSync(away, checkout);
    }
    expect((await map(ids().release.id)).readiness.canRun).toBe(true);
  });

  it("says of a gate only an agent asks for that it opens when requested, and names no command", async () => {
    const m = await withFactoryYaml(
      "release-train",
      (data) => {
        const blueprint = objectOf(data["blueprint"], "blueprint");
        const stages = objectOf(blueprint["stages"], "blueprint.stages");
        const release = objectOf(stages["release"], "the release stage");
        const gates = objectOf(release["gates"], "its gates");
        const cut = objectOf(gates["cut"], "the gate cut");
        objectOf(cut["x-ofs"], "its x-ofs")["openIf"] = "requested";
      },
      () => map(ids().release.id),
    );
    const gate = stageOf(m, "release").gates[0];
    expect(gate).toMatchObject({ name: "cut", opens: "requested" });
    expect(gate?.openIf).toBeUndefined();
  });

  it("says the factory was renamed when factory.yaml no longer names what the registry does", async () => {
    const m = await withFactoryYaml(
      "release-train",
      (data) => (data["name"] = "release-train-renamed"),
      () => map(ids().release.id),
    );
    expect(m.readiness.canRun).toBe(false);
    expect(m.readiness.renamed).toEqual({
      registeredAs: "release-train",
      nowNamed: "release-train-renamed",
    });
    expect(
      m.diagnostics.some(
        (d) => d.code === "factory/renamed" && d.severity === "error",
      ),
    ).toBe(true);
    // The files are valid, so the graph is still there to look at.
    expect(m.blueprint?.stages.length).toBeGreaterThan(0);
  });

  it("refuses when a setting the schema allows cannot be read, and draws no graph", async () => {
    const m = await withFactoryYaml(
      "release-train",
      (data) => {
        // The schema allows `outputSchema: true`; the executor's reader wants a mapping.
        const blueprint = objectOf(data["blueprint"], "blueprint");
        const stages = objectOf(blueprint["stages"], "blueprint.stages");
        objectOf(stages["triage"], "the triage stage")["x-ofs"] = {
          maxVisits: 3,
          outputSchema: true,
        };
      },
      () => map(ids().release.id),
    );
    expect(m.blueprint).toBeUndefined();
    expect(m.readiness.canRun).toBe(false);
    expect(m.readiness.other.join(" ")).toContain("outputSchema");
    expect(
      m.diagnostics.some((d) => d.code === "x-ofs/unreadable-setting"),
    ).toBe(true);
    // The factory is still named and its workers still listed: never a blank page.
    expect(m.factory.name).toBe("release-train");
    expect(m.workers.length).toBeGreaterThan(0);
  });
});

describe("GET /api/factory/<id>/live", () => {
  it("says where each unfinished task is and how often each stage was entered", async () => {
    const live = await json<FactoryLiveResponse>(
      port,
      `/api/factory/${ids().storefront.id}/live`,
    );
    expect(live.now).toBe("2026-03-08T15:00:00.000Z");
    // The queued task never started a stage, so it is nowhere; the others sit where they stopped.
    expect(
      live.positions.map((p) => [p.id, p.stage, p.status]).toSorted(),
    ).toEqual(
      [
        [idOf(fixture.manifest.tasks, "running"), "implement", "running"],
        [idOf(fixture.manifest.tasks, "waiting"), "implement", "waiting_gate"],
      ].toSorted(),
    );
    expect(live.stages["implement"]?.here).toBe(2);
    expect(live.stages["implement"]?.entries).toBeGreaterThanOrEqual(7);
    expect(live.stages["plan"]?.here).toBe(0);
    expect(live.stages["report"]?.entries).toBeGreaterThanOrEqual(3);
    expect(live.visits).toEqual([]);
  });

  it("counts the tasks that entered a stage, each once however often it came back", async () => {
    const live = await json<FactoryLiveResponse>(
      port,
      `/api/factory/${ids().storefront.id}/live`,
    );
    for (const [name, stage] of Object.entries(live.stages)) {
      expect(stage.tasks, name).toBeDefined();
      expect(stage.tasks, name).toBeLessThanOrEqual(stage.entries);
    }
    // One task of the seven came back to implement: eight entries, seven tasks.
    expect(live.stages["implement"]).toMatchObject({ entries: 8, tasks: 7 });
    expect(live.stages["report"]).toMatchObject({ entries: 3, tasks: 3 });
  });

  it("gives a stage its recent entries, newest first, with the task behind each", async () => {
    const live = await json<FactoryLiveResponse>(
      port,
      `/api/factory/${ids().storefront.id}/live?stage=plan`,
    );
    expect(live.visits.length).toBeGreaterThanOrEqual(5);
    const times = live.visits.map((v) => v.at);
    expect([...times].toSorted().toReversed()).toEqual(times);
    for (const visit of live.visits) {
      expect(visit.taskId).toMatch(/^t-/);
      expect(visit.title).not.toBe("");
      expect(visit.visit).toBeGreaterThanOrEqual(1);
    }
    // The kickback task entered `plan` twice.
    const kickback = live.visits.filter(
      (v) => v.taskId === fixture.manifest.tasks["kickback"],
    );
    expect(kickback.map((v) => v.visit).toSorted()).toEqual([1, 2]);
  });

  it("is empty for a factory that has never run, and never fails", async () => {
    const live = await json<FactoryLiveResponse>(
      port,
      `/api/factory/${ids().release.id}/live?stage=compile`,
    );
    expect(live).toMatchObject({ stages: {}, positions: [], visits: [] });
  });
});

describe("the permission policy of a machine that overrides it", () => {
  it("layers the machine config over the runtime and marks what each layer did", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-ui-policy-"));
    try {
      cpSync(join(fixture.dir, "fx"), join(dir, "fx"), { recursive: true });
      const home = join(dir, "fx", "home");
      const parsed: Json = parse(
        readFileSync(join(home, "config.yaml"), "utf8"),
      );
      const config = objectOf(parsed, "config.yaml");
      // `replace` drops the runtime's rules; the one rule left is the machine's.
      config["permissions"] = {
        default: "allow",
        mode: "replace",
        rules: [
          {
            action: "deny",
            kinds: ["execute"],
            reason: "no command on this machine",
          },
        ],
      };
      writeFileSync(join(home, "config.yaml"), stringify(config));
      const read = new ReadHome({
        env: { ...process.env, OFS_HOME: home },
        now: () => FIXTURE_NOW,
      });
      const entry = read.registered().find((f) => f.name === "release-train");
      if (!entry) throw new Error("release-train");
      const server = await startUiServer({
        home: read,
        port: 0,
        webRoot: PAGE_ROOT,
        now: () => FIXTURE_NOW,
        offsetMinutes: () => 0,
      });
      try {
        const m = await json<FactoryMapResponse>(
          server.port,
          `/api/factory/${entry.id}`,
        );
        expect(m.permissions.default).toBe("allow");
        expect(m.permissions.machineReplaced).toBe(true);
        expect(m.permissions.factoryReplaced).toBe(false);
        expect(m.permissions.rules.map((r) => [r.from, r.action])).toEqual([
          ["machine", "deny"],
          ["factory", "deny"],
        ]);
      } finally {
        await server.close();
        read.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a factory that does not validate", () => {
  it("shows its diagnostics instead of a blueprint, and never a blank answer", async () => {
    const broken =
      'schemaVersion: "0.2.0"\nname: storefront\nblueprint:\n  worker: nobody\n  start:\n    to: nowhere\n';
    const file = join(entryOf("storefront").path, "factory.yaml");
    await withFile(file, broken, async () => {
      const m = await map(ids().storefront.id);
      expect(m.blueprint).toBeUndefined();
      expect(m.diagnostics.length).toBeGreaterThan(0);
      expect(m.diagnostics.some((d) => d.severity === "error")).toBe(true);
      expect(m.factory.name).toBe("storefront");
      expect(m.readiness.canRun).toBe(false);
      // The live layer still works: the log is readable even when the files are not.
      const live = await json<FactoryLiveResponse>(
        port,
        `/api/factory/${ids().storefront.id}/live`,
      );
      expect(live.positions.length).toBeGreaterThan(0);
    });
    // The file is back as it was, so the factory is whole again.
    expect(
      (await map(ids().storefront.id)).blueprint?.stages.map((s) => s.name),
    ).toEqual(["plan", "implement", "report"]);
  });
});
