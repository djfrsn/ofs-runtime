/**
 * The Blueprint page's drawing, of the factories this repository has: its own (`factory/`) and
 * every example. Each is read as the control room's server reads it (`factoryMap`), so the layout
 * is tested on what it will be given, and nothing may be wrong with any drawing.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { problemsOf } from "../../app/src/pages/blueprint/layout/check.ts";
import { layoutBlueprint } from "../../app/src/pages/blueprint/layout/layout.ts";
import { ReadHome } from "../../src/runtime/read.js";
import { UiContext } from "../../src/ui/server/context.js";
import { factoryMap } from "../../src/ui/server/factory-map.js";

const ROOT = resolve(import.meta.dirname, "../..");
const home = mkdtempSync(join(tmpdir(), "ofs-blueprint-layout-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const ctx = new UiContext(
  new ReadHome({ env: { ...process.env, OFS_HOME: home } }),
  Date.now,
  () => 0,
);

const examples = readdirSync(join(ROOT, "examples"))
  .flatMap((name) => [
    join("examples", name),
    join("examples", name, "factory"),
  ])
  .filter((folder) => existsSync(join(ROOT, folder, "factory.yaml")));

const FOLDERS = ["factory", ...examples];

/** Factories that are whole by themselves, so these are certainly drawn. */
const NEEDS_NOTHING_ELSE = [
  "factory",
  "examples/sample-factory",
  "examples/review-loop-factory",
];

it("the example that names groups is drawn with them: stages of the path, and their detours", async () => {
  const folder = "examples/review-loop-factory";
  const entry = { id: folder, name: folder, path: join(ROOT, folder) };
  const { blueprint } = await factoryMap(ctx, entry);
  if (blueprint === undefined) throw new Error("the example does not load");
  const groups = layoutBlueprint(blueprint).nodes.filter(
    (node) => node.kind === "group",
  );
  expect(groups.map(({ name, members }) => [name.join(" "), members])).toEqual([
    ["Change", ["implement", "deliver"]],
    ["Review by people", ["wait_for_review", "plan_fix", "fix"]],
  ]);
});

describe("the drawing of a blueprint", () => {
  it("is tested on this repository's factory and on its examples", () => {
    expect(FOLDERS).toContain("factory");
    expect(FOLDERS.length).toBeGreaterThan(10);
  });

  it.each(FOLDERS)("%s: is drawn whole, the same each time", async (folder) => {
    const entry = { id: folder, name: folder, path: join(ROOT, folder) };
    const { blueprint, diagnostics } = await factoryMap(ctx, entry);
    // An example that needs a component this machine has not fetched has no blueprint to draw.
    if (blueprint === undefined) {
      expect(diagnostics.length).toBeGreaterThan(0);
      expect(NEEDS_NOTHING_ELSE).not.toContain(folder);
      return;
    }
    const drawing = layoutBlueprint(blueprint);
    expect(problemsOf(drawing, blueprint)).toEqual([]);
    expect(layoutBlueprint(structuredClone(blueprint))).toEqual(drawing);
    const drawn = drawing.nodes.filter(
      (node) => node.kind === "stage" || node.kind === "scope",
    );
    expect(drawn).toHaveLength(blueprint.stages.length);
    expect(
      problemsOf(layoutBlueprint(blueprint, { narrow: 300 }), blueprint),
    ).toEqual([]);
  });
});
