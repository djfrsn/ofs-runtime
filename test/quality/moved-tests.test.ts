import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { testsNaming } from "../../quality/moved-tests.ts";
import { copyRepo } from "../helpers/repo-template.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const CHECK = fileURLToPath(
  new URL("../../quality/moved-check.ts", import.meta.url),
);

describe("the tests that name a changed file", () => {
  const texts = new Map([
    ["test/a.test.ts", 'import { a } from "../src/a.js";'],
    ["test/b.test.ts", 'await import("../src/b/index.js");'],
    ["test/script.test.ts", 'new URL("../factory/x.mjs", import.meta.url)'],
    ["test/none.test.ts", 'import { join } from "node:path";'],
    ["test/browser/a.test.ts", 'import { a } from "../../src/a.js";'],
    ["app/src/view.test.tsx", 'import { View } from "./view";'],
    ["ui/src/a.test.ts", 'import { a } from "../../src/a";'],
  ]);

  it("are those that import it or name its path, by package, and changed tests themselves", () => {
    const naming = (...changed: string[]) => testsNaming(texts, changed);
    expect(naming("src/a.ts")).toEqual({
      ".": ["test/a.test.ts"],
      app: [],
      ui: ["ui/src/a.test.ts"],
    });
    expect(naming("src/b/index.ts")["."]).toEqual(["test/b.test.ts"]);
    expect(naming("factory/x.d.mts")["."]).toEqual(["test/script.test.ts"]);
    expect(naming("app/src/view.tsx").app).toEqual(["app/src/view.test.tsx"]);
    expect(naming("app/src/view/index.tsx").app).toEqual([
      "app/src/view.test.tsx",
    ]);
    expect(naming("test/none.test.ts")["."]).toEqual(["test/none.test.ts"]);
    expect(naming("src/aa.ts", "test/browser/a.test.ts", "gone.ts")).toEqual({
      ".": [],
      app: [],
      ui: [],
    });
  });
});

/** A script that prints `name`, its words and the landing's settings it sees, then runs `more`. */
const says = (name: string, more = "") =>
  `node -e "console.log('${name}', ...process.argv.slice(1), Object.keys(process.env).filter((n) => n.startsWith('LAND_')).join());${more}" --`;

/** A repository whose scripts print their package and what they were given, or fail. */
function repo(rootTest = "") {
  const manifest = (name: string, more = "") =>
    JSON.stringify({
      scripts: { typecheck: says(`${name}:types`), test: says(name, more) },
    });
  return copyRepo(temp("moved"), {
    "package.json": manifest("root", rootTest),
    "app/package.json": manifest("app"),
    "ui/package.json": manifest("ui"),
    "test/a.test.ts": 'import "../src/a.js";',
    "test/docs.test.ts": "",
    "app/src/v.test.tsx": 'import "./v";',
  });
}

/** Runs the short check as a landing does, with the two lists: what its scripts printed. */
function run(cwd: string, moved: { base: string[]; change: string[] }) {
  const out = temp("lists");
  mkdirSync(out, { recursive: true });
  const list = join(out, "moved.json");
  writeFileSync(list, JSON.stringify(moved));
  const ran = spawnSync(process.execPath, [CHECK], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LAND_MOVED_FILES: list },
  });
  const said = z.string().parse(ran.stdout).split(/\r?\n/);
  return {
    status: ran.status,
    err: ran.stderr,
    said: said
      .map((line) => line.trim())
      .filter((l) => /^(root|app|ui)/.test(l)),
  };
}

describe("this repository's short check of a landing", () => {
  it("type-checks the root and app/, and runs the tests that name a file of either side", () => {
    const ran = run(repo(), { base: ["src/a.ts"], change: ["src/b.ts"] });
    expect(ran.status, ran.err).toBe(0);
    expect(ran.said).toEqual([
      "app:types",
      "root:types",
      "root test/a.test.ts",
    ]);

    const both = run(repo(), {
      base: ["app/src/v.tsx"],
      change: ["docs/x.md", "ui/src/u.ts"],
    });
    expect(both.said).toEqual([
      "ui:types",
      "app:types",
      "root:types",
      "root test/docs.test.ts",
      "app src/v.test.tsx",
    ]);
  });

  it("fails when a test fails", () => {
    const failing = repo("process.exit(3)");
    const ran = run(failing, { base: ["src/a.ts"], change: [] });
    expect(ran.status).not.toBe(0);
  });
});
