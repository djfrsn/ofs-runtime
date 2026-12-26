/**
 * The icon and the tint a factory chooses for a stage, a scope or a gate (`x-ofs.ui`), as the
 * control room's server sends them: a name of the list is sent, one that is not in it is left out
 * and warned of, and the blueprint is drawn all the same. And the group it names (`x-ofs.group`).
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
import { afterAll, expect, it } from "vitest";
import { STAGE_ICONS, STAGE_TINTS } from "../../src/app/stage-looks.js";
import { ReadHome } from "../../src/runtime/read.js";
import { UiContext } from "../../src/ui/server/context.js";
import { factoryMap } from "../../src/ui/server/factory-map.js";

const SAMPLE = resolve(import.meta.dirname, "../../examples/sample-factory");
const home = mkdtempSync(join(tmpdir(), "ofs-blueprint-looks-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const ctx = new UiContext(
  new ReadHome({ env: { ...process.env, OFS_HOME: home } }),
  Date.now,
  () => 0,
);

/** The sample factory, with `change` applied to the text of its file. */
function changed(name: string, change: (text: string) => string) {
  const path = join(home, name);
  cpSync(SAMPLE, path, { recursive: true });
  const file = join(path, "factory.yaml");
  writeFileSync(file, change(readFileSync(file, "utf8")));
  return factoryMap(ctx, { id: name, name, path });
}

const looks = (
  things: readonly { name: string; icon?: string; tint?: string }[],
) =>
  Object.fromEntries(
    things.map(({ name, icon, tint }) => [name, { icon, tint }]),
  );

it("sends what the factory chose: for a stage, a scope and a gate, each key by itself", async () => {
  const map = await changed("chosen", (text) => text);
  expect(map.diagnostics.filter((d) => d.code.startsWith("x-ofs/"))).toEqual(
    [],
  );
  expect(looks(map.blueprint?.stages ?? [])).toEqual({
    plan: { icon: "map", tint: "teal" },
    build: { icon: "factory", tint: "slate" },
    implement: { icon: "code", tint: "blue" },
    review: { icon: undefined, tint: "plum" },
    report: { icon: "send", tint: "sand" },
    answer: { icon: undefined, tint: undefined },
    propose: { icon: undefined, tint: undefined },
  });
  const plan = map.blueprint?.stages.find((stage) => stage.name === "plan");
  expect(looks(plan?.gates ?? [])).toEqual({
    plan_approval: { icon: "check", tint: undefined },
  });
  // A stage that says nothing has neither key, so an older page reads the same answer.
  const answer = map.blueprint?.stages.find((stage) => stage.name === "answer");
  expect(answer).not.toHaveProperty("icon");
  expect(answer).not.toHaveProperty("tint");
});

it("a name that is not in the list is a warning that names the stage, the value and the list; the blueprint is still sent, without it", async () => {
  const map = await changed("unknown", (text) =>
    text
      .replace(
        "ui: { icon: map, tint: teal }",
        "ui: { icon: rocket, tint: teal }",
      )
      .replace("ui: { icon: check }", "ui: { tint: mauve }"),
  );
  expect(map.blueprint).toBeDefined();
  expect(map.readiness.other).toEqual([]);
  const found = map.diagnostics
    .filter((d) => d.code.startsWith("x-ofs/"))
    .toSorted((a, b) => a.code.localeCompare(b.code));
  expect(
    found.map(({ code, severity, pointer }) => ({ code, severity, pointer })),
  ).toEqual([
    {
      code: "x-ofs/unknown-icon",
      severity: "warning",
      pointer: "/blueprint/stages/plan/x-ofs/ui/icon",
    },
    {
      code: "x-ofs/unknown-tint",
      severity: "warning",
      pointer: "/blueprint/stages/plan/gates/plan_approval/x-ofs/ui/tint",
    },
  ]);
  expect(found[0]?.message).toBe(
    `stage plan: x-ofs.ui.icon is "rocket", which is no icon of the control room; it is one of ${STAGE_ICONS.join(", ")}`,
  );
  expect(found[1]?.message).toBe(
    `gate plan_approval of stage plan: x-ofs.ui.tint is "mauve", which is no tint of the control room; it is one of ${STAGE_TINTS.join(", ")}`,
  );
  const plan = map.blueprint?.stages.find((stage) => stage.name === "plan");
  expect(plan).not.toHaveProperty("icon");
  expect(plan?.tint).toBe("teal");
  expect(plan?.gates[0]).not.toHaveProperty("tint");
});

it("sends the group a stage names, without the space around it, and nothing for one that names none", async () => {
  const map = await changed("groups", (text) =>
    text
      .replace(
        "ui: { icon: map, tint: teal }",
        "ui: { icon: map, tint: teal }\n        group: ' Plan first '",
      )
      .replace(
        "ui: { tint: plum }",
        "ui: { tint: plum }\n            group: Work",
      ),
  );
  expect(map.diagnostics.filter((d) => d.pointer?.includes("x-ofs"))).toEqual(
    [],
  );
  const groups = map.blueprint?.stages.flatMap((stage) =>
    "group" in stage ? [[stage.name, stage.group]] : [],
  );
  expect(groups).toEqual([
    ["plan", "Plan first"],
    ["review", "Work"],
  ]);
});

it("an unknown key under x-ofs.ui, and a value that is no name, are the schema's errors: no blueprint", async () => {
  const key = await changed("key", (text) =>
    text.replace("ui: { icon: check }", "ui: { icon: check, colour: red }"),
  );
  expect(key.blueprint).toBeUndefined();
  expect(key.diagnostics.map((d) => [d.code, d.severity])).toContainEqual([
    "schema/unknown-property",
    "error",
  ]);
  expect(key.diagnostics.map((d) => d.pointer).join(" ")).toContain(
    "/blueprint/stages/plan/gates/plan_approval/x-ofs/ui",
  );
  const value = await changed("value", (text) =>
    text.replace("ui: { icon: check }", "ui: { icon: 7 }"),
  );
  expect(value.blueprint).toBeUndefined();
  expect(value.diagnostics.map((d) => d.code)).toContain("schema/type");
});
