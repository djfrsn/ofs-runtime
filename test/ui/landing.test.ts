/**
 * How a factory's file says its changes land (`src/ui/server/api/landing.ts`): read from files
 * written here, one for each way of saying it, from this repository's own factory, and over the
 * route. What a file does not say is absent from the answer.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { LandingResponse } from "../../src/ui/server/api/landing-types.js";
import { landingOf, strategyDoes } from "../../src/ui/server/api/landing.js";
import { FACTORY } from "../runtime/own-factory-yaml.js";
import {
  FIXTURE_HOOK_MS,
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

/** A factory's folder with these files. */
function folderOf(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "ofs-landing-"));
  folders.push(root);
  for (const [name, text] of Object.entries(files)) {
    const file = join(root, ...name.split("/"));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

const ASKS = '// Ask a person.\n\nprocess.stdout.write("ask\\n");\n';

interface Written {
  readonly by?: string;
  readonly implementTo?: string;
  readonly strategy?: string;
  readonly tag?: string;
}

/** A factory that lands, checks early and mends, as this repository's scripts are declared. */
const yaml = ({
  by = "direct",
  implementTo = "opens",
  strategy = "strategy.mjs",
  tag = "",
}: Written = {}) => `schemaVersion: "0.2.0"
name: shop
repositories:
  - { owner: example-org, name: shop-web }
  - { owner: example-org, name: shop-api }
${tag}
blueprint:
  stages:
    implement:
      to: ${implementTo}
    opens:
      to: review
    review:
      to:
        - stage: reads
        - stage: lands
    reads:
      x-ofs:
        run:
          command: node factory/land/early.mjs
          env:
            PULL_REQUEST: "{{outputs.opens.pullRequest}}"
      to: lands
    waits:
      x-ofs: { run: { command: node factory/land/queue.mjs, env: { LAND_BY: person } } }
      to: end
    lands:
      x-ofs:
        atVisitLimit: { gate: true, accept: waits }
        run:
          command: node factory/land/mend.mjs land
          env:
            LAND_BY: ${by}
      to: end
    mends:
      x-ofs:
        run:
          command: node factory/land/mend.mjs
          env:
            LAND_BASE: trunk
            LAND_BY: queue
            MEND_STRATEGY: ${strategy}
      to: reverts
    reverts:
      x-ofs: { run: { command: x, env: { LAND_BY: queue, MEND_FACTS: "{}" } } }
      to: end
`;

const watch = (more = "") =>
  `---\ndisplayName: Red\n${more}stage: mends\n---\nMain is red.\n`;

const files = (written: Written = {}, more: Record<string, string> = {}) => ({
  "factory.yaml": yaml(written),
  "land/mend.mjs": "",
  "land/strategy.mjs": ASKS,
  ...more,
});

/** The line of the file the answer names, without the room before it. */
const lineAt = (root: string, line = 0) => {
  const lines = readFileSync(join(root, "factory.yaml"), "utf8").split("\n");
  return lines[line - 1]?.trim();
};

describe("what the file says", () => {
  it("each part is read with the line it is set on", () => {
    const root = folderOf(
      files(
        { tag: "x-ofs:\n  taskTag: shop-task" },
        { "automations/red/automation.md": watch() },
      ),
    );
    const said = landingOf(root);
    expect(said).toMatchObject({
      repositories: ["shop-web", "shop-api"],
      base: "trunk",
      lands: { by: "direct" },
      early: { wait: true },
      red: {
        does: "ask",
        script: "land/strategy.mjs",
        watch: { automation: "red", on: true },
      },
      tag: { tag: "shop-task" },
      defaultTag: "ofs-task",
    });
    expect(lineAt(root, said.lands?.line)).toBe("LAND_BY: direct");
    expect(lineAt(root, said.early?.line)).toBe("to: opens");
    expect(lineAt(root, said.red?.line)).toBe("MEND_STRATEGY: strategy.mjs");
    expect(lineAt(root, said.tag?.line)).toBe("taskTag: shop-task");
  });

  it.each(["queue", "merge", "person"])("a change lands by %s", (by) => {
    expect(landingOf(folderOf(files({ by }))).lands?.by).toBe(by);
  });

  it("a way of landing it does not know is declared, and not named", () => {
    const { lands } = landingOf(folderOf(files({ by: "pigeon" })));
    expect(lands).toEqual({ line: expect.any(Number) });
  });

  it("the early checks are off when no edge goes to the stage that opens the draft", () => {
    const root = folderOf(files({ implementTo: "review" }));
    const { early } = landingOf(root);
    expect(early?.wait).toBe(false);
    expect(lineAt(root, early?.line)).toBe("opens:");
  });

  it("an edge in a list has the line of its entry", () => {
    const root = folderOf(
      files({ implementTo: "\n        - review\n        - opens" }),
    );
    const { early } = landingOf(root);
    expect(early?.wait).toBe(true);
    expect(lineAt(root, early?.line)).toBe("- opens");
  });

  it("a stage no edge goes to does not land: a landing that is switched off is not said", () => {
    const text = yaml().replaceAll(/(stage|to): lands/g, "$1: end");
    expect(
      landingOf(folderOf({ ...files(), "factory.yaml": text })).lands,
    ).toBeUndefined();
  });

  it("a tag the runtime refuses is declared, and not given", () => {
    const { tag } = landingOf(
      folderOf(files({ tag: 'x-ofs:\n  taskTag: "not a tag!"' })),
    );
    expect(tag).toEqual({ line: 7 });
  });

  it("a file that says none of it gives no part, and no default in its place", () => {
    const said = landingOf(
      folderOf({
        "factory.yaml":
          'schemaVersion: "0.2.0"\nname: plain\nblueprint:\n  stages:\n    implement: { to: end }\n',
      }),
    );
    expect(said).toEqual({ repositories: [], defaultTag: "ofs-task" });
  });

  it("a file that cannot be read is said", () => {
    for (const text of ["name: [", ""])
      expect(landingOf(folderOf({ "factory.yaml": text })).problem).toBe(
        "factory.yaml cannot be read",
      );
  });
});

/** A script that prints one word. */
const word = (one: string) =>
  `// A comment.\nprocess.stdout.write("${one}\\n");\n`;

/** What a script of this repository's own does. */
const shipped = (name: string) =>
  strategyDoes(readFileSync(join(FACTORY, "land", name), "utf8"));

describe("the strategy for a red branch", () => {
  it("is known by what its script does, and not by its name", () => {
    expect(strategyDoes(word("revert"))).toBe("revert");
    expect(strategyDoes(word("fix"))).toBe("fix");
    expect(strategyDoes(ASKS)).toBe("ask");
    expect(strategyDoes(word("maybe"))).toBe("custom");
    expect(
      strategyDoes(`if (late) process.stdout.write("fix");\n${word("revert")}`),
    ).toBe("custom");
  });

  it("the three that ship with this repository are read as what they are", () => {
    expect(shipped("strategy.mjs")).toBe("ask");
    expect(shipped("strategy.revert-first.mjs")).toBe("revert");
    expect(shipped("strategy.fix-first.mjs")).toBe("fix");
  });

  it("a script of the team's own is custom, by its path in the factory", () => {
    const { red } = landingOf(
      folderOf(
        files(
          { strategy: "./ours.mjs" },
          { "land/ours.mjs": "const word = pick();\n" },
        ),
      ),
    );
    expect(red).toMatchObject({ does: "custom", script: "land/ours.mjs" });
  });

  it("a script that is not in the factory's folder is named without a folder, and not read", () => {
    const root = folderOf(files({}, { "land/real.mjs": ASKS }));
    symlinkSync(join(root, "land/real.mjs"), join(root, "land/linked.mjs"));
    for (const [strategy, script] of [
      ["missing.mjs", "missing.mjs"],
      ["/srv/scripts/away.mjs", "away.mjs"],
      ["../../away.mjs", "away.mjs"],
      ["linked.mjs", "linked.mjs"],
    ] as const) {
      writeFileSync(join(root, "factory.yaml"), yaml({ strategy }));
      const { red } = landingOf(root);
      expect(red?.script).toBe(script);
      expect(red?.does, strategy).toBeUndefined();
    }
  });

  it("says when the automation that starts it is switched off, or there is none", () => {
    const off = landingOf(
      folderOf(
        files(
          {},
          { "automations/red/automation.md": watch("enabled: false\n") },
        ),
      ),
    );
    expect(off.red?.watch).toEqual({ automation: "red", on: false });
    expect(landingOf(folderOf(files())).red?.watch).toBeUndefined();
  });
});

it("this repository's own factory says all but the tag, each on a line that has it", () => {
  const said = landingOf(FACTORY);
  expect(said.repositories).toEqual(["ofs-runtime"]);
  expect(said.base).toBe("main");
  expect(lineAt(FACTORY, said.lands?.line)).toBe(`LAND_BY: ${said.lands?.by}`);
  expect(lineAt(FACTORY, said.early?.line)).toMatch(/early_checks/);
  expect(lineAt(FACTORY, said.red?.line)).toMatch(/^MEND_STRATEGY: /);
  expect(said.red?.does).toBeDefined();
  expect(said.red?.watch?.automation).toBe("self-healing");
});

describe("GET /api/factory/<id>/landing", () => {
  let fixture: Fixture;
  let ui: Running;
  beforeAll(async () => {
    fixture = await makeFixture();
    ui = await serve(fixture);
  }, FIXTURE_HOOK_MS);
  afterAll(async () => {
    await ui?.close();
    fixture?.cleanup();
  });

  it("answers for a factory that declares none of it, and is 404 for one that is not registered", async () => {
    const { id } = fixture.manifest.factories.storefront;
    const { port } = ui.server;
    const said = await json<LandingResponse>(
      port,
      `/api/factory/${id}/landing`,
    );
    expect(said.factory).toEqual({ id, name: "storefront" });
    expect(said.problem).toBeUndefined();
    expect(said.lands).toBeUndefined();
    expect(said.early).toBeUndefined();
    expect(said.red).toBeUndefined();
    expect(said.tag).toBeUndefined();
    expect(said.defaultTag).toBe("ofs-task");
    expect((await http(port, "/api/factory/nothing/landing")).status).toBe(404);
  });
});
