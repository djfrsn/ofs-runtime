// @module-tag ordinary
/**
 * What the map says of the ways a task can take that a stage's `to` does not name, and of the gates
 * whose answer picks the way: of the factories this repository has, read as the server reads them,
 * and of stages written here for the cases those do not have.
 */
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { readBlueprint } from "../../app/src/pages/blueprint/layout/routes.ts";
import { ReadHome } from "../../src/runtime/read.js";
import { UiContext } from "../../src/ui/server/context.js";
import { factoryMap } from "../../src/ui/server/factory-map.js";

const ROOT = resolve(import.meta.dirname, "../..");
const home = mkdtempSync(join(tmpdir(), "ofs-blueprint-routes-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const ctx = new UiContext(
  new ReadHome({ env: { ...process.env, OFS_HOME: home } }),
  Date.now,
  () => 0,
);

async function blueprintOf(folder: string) {
  const entry = { id: folder, name: folder, path: resolve(ROOT, folder) };
  const { blueprint, diagnostics } = await factoryMap(ctx, entry);
  if (blueprint === undefined)
    throw new Error(`no blueprint: ${JSON.stringify(diagnostics)}`);
  return blueprint;
}

describe("this repository's factory", () => {
  it("sends the way of a visit limit and the way back of a delivery, each with its condition", async () => {
    const { stages } = await blueprintOf("factory");
    expect(
      stages.flatMap((stage) =>
        (stage.otherRoutes ?? []).map((route) => [stage.name, route]),
      ),
    ).toEqual([
      [
        "implement",
        {
          by: "limit",
          to: "deliver",
          when: "After 6 visits, when a person accepts the work as it is.",
        },
      ],
      [
        "deliver",
        {
          by: "rework",
          to: "implement",
          when: "The change conflicts with the target branch, or a check of the delivery fails.",
        },
      ],
      [
        "land",
        {
          by: "limit",
          to: "merge",
          when: "After 4 visits, when a person accepts the work as it is.",
        },
      ],
    ]);
  });

  it("says of which gates the answer picks the way: of none that has one way after it, or that only the agent asks for", async () => {
    const { stages } = await blueprintOf("factory");
    const gates = stages.flatMap((stage) =>
      stage.gates.map((gate) => [gate.name, gate.picksRoute === true]),
    );
    expect(Object.fromEntries(gates)).toEqual({
      criteria: true,
      proposal: true,
      ship: true,
      mend: true,
      data: true,
      blocked: false,
      gone: false,
    });
  });

  it("has the normal path, the detours and the other starts its drawing is made of", async () => {
    const root = readBlueprint(await blueprintOf("factory")).get("root");
    expect(root?.path).toEqual([
      "implement",
      "review",
      "pages_changed",
      "deliver",
      "ship_facts",
      "ship",
      "land",
    ]);
    expect(root?.detours.map((detour) => detour.stage)).toEqual([
      "mended",
      "walkthrough",
      "mend",
      "merge",
    ]);
    expect(root?.starts).toEqual([
      "criteria",
      "propose",
      "qa",
      "send_backs",
      "send_backs_record",
      "broken",
      "test_times",
      "tested",
      "release",
      "deploy",
      "deploy_install",
      "deploy_data",
      "deploy_put",
      "deploy_health",
      "deploy_back",
      "deploy_back_health",
      "deployed",
    ]);
  });
});

describe("a factory with a proof plan, a gate after the plan and a delivery that is checked", () => {
  /** The example with a proof plan, its last stage made one that asks and delivers. */
  async function changed() {
    const folder = join(home, "factory");
    cpSync(join(ROOT, "examples/proof-factory"), folder, { recursive: true });
    const file = join(folder, "factory.yaml");
    const data = parse(readFileSync(file, "utf8"));
    const { stages } = data.blueprint;
    stages.implement.to = [
      {
        stage: "deliver",
        when: "The change is small.",
        "x-ofs": { when: { output: "size", equals: "small" } },
      },
      { stage: "end", when: "Any other change." },
    ];
    stages.implement.gates = {
      look: {
        prompt: "Is this what you asked for?",
        outputs: "yes or no",
        "x-ofs": { answers: ["yes", "no"] },
      },
    };
    stages.deliver = {
      worker: "implementer",
      prompt: "Deliver the change.",
      "x-ofs": {
        maxVisits: 1,
        atVisitLimit: { accept: "end" },
        deliver: { sync: true, rework: "implement" },
        checks: [{ name: "tests", run: "node --test" }],
      },
      to: "end",
    };
    writeFileSync(file, stringify(data));
    const { stages: read } = await blueprintOf(folder);
    return new Map(read.map((stage) => [stage.name, stage]));
  }

  it("sends the way to the plan that is made again, of the stage after it alone", async () => {
    const stages = await changed();
    expect(stages.get("implement")?.otherRoutes).toEqual([
      {
        by: "replan",
        to: "plan",
        when: "An answer at its gate changed the acceptance criteria, so the proof plan is made again.",
      },
    ]);
    expect(stages.get("plan")?.otherRoutes).toBeUndefined();
  });

  it("names both things that send a delivery back, and one visit as one", async () => {
    const stages = await changed();
    expect(stages.get("deliver")?.otherRoutes).toEqual([
      {
        by: "limit",
        to: "end",
        when: "After 1 visit, when a person accepts the work as it is.",
      },
      {
        by: "rework",
        to: "implement",
        when: "The change conflicts with the target branch, or a check of the delivery fails.",
      },
    ]);
  });

  it("marks the way that is taken when no condition holds; a gate whose answer no condition reads picks nothing", async () => {
    const stages = await changed();
    const implement = stages.get("implement");
    expect(implement?.to).toEqual([
      { to: "deliver", when: "The change is small." },
      { to: "end", when: "Any other change.", fallback: true },
    ]);
    expect(implement?.gates[0]?.picksRoute).toBeUndefined();
    // The worker of the scope reads the answer of the plan's gate and takes one of two ways.
    expect(stages.get("plan")?.gates[0]?.picksRoute).toBe(true);
  });
});
