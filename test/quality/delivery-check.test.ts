// @module-tag protection
/**
 * The quick check of this factory's delivery (quality/delivery-check.ts): what it runs, what it
 * finds on a branch that main was merged into, and that what it does not find is stopped at the
 * landing by the whole check. The repository is a small one with stand-ins for the scripts; the
 * events, their words and the test that holds them together are this repository's own.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect } from "vitest";
import { REPOSITORY_RULES, rulesOf } from "../../quality/repository-rules.ts";
import {
  CHECK,
  git,
  it as itWithRepos,
  type Landing,
} from "../factory/direct-repos.js";
import { BESIDE } from "../helpers/beside.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = join(ROOT, "quality", "delivery-check.ts");
const EVENT_WORDS = "test/ui/event-words.test.ts";

/** The files of `folder` in this repository whose name begins with `name`, by path. */
const own = (folder: string, name = "") =>
  readdirSync(join(ROOT, folder))
    .filter((file) => file.startsWith(name) && file.endsWith(".ts"))
    .map((file) => `${folder}/${file}`);

/** A package whose scripts say that they ran; its `test` is `test` when that is given. */
function manifest(name: string, test?: string): string {
  // The shell's own word on every system, with the arguments npm adds after it.
  const says = (script: string) => `echo ran ${name} ${script}`;
  const scripts = Object.fromEntries(
    ["typecheck", "format:check", "pins", "test", "test:coverage"].map(
      (script) => [script, says(script)],
    ),
  );
  if (test !== undefined) scripts["test"] = test;
  return JSON.stringify({ scripts });
}

/** What main starts with. Every listed test is there, and that of the events' words is real. */
function seed() {
  const vitest = join(ROOT, "node_modules", "vitest", "vitest.mjs");
  const real = [
    EVENT_WORDS,
    ...own("src/exec/events"),
    ...own("app/src/pages/task", "event-words"),
  ];
  return {
    ...Object.fromEntries(
      Object.keys(REPOSITORY_RULES).map((file) => [file, ""]),
    ),
    ...Object.fromEntries(
      real.map((file) => [file, readFileSync(join(ROOT, file), "utf8")]),
    ),
    "package.json": manifest("root", "node words.cjs"),
    "app/package.json": manifest("app"),
    "vitest.config.mjs": `export default { test: { include: ["${EVENT_WORDS}"] } };\n`,
    // Of the tests it is given it runs the one that is real.
    "words.cjs": `const { spawnSync } = require("node:child_process");
console.log("ran root test", ...process.argv.slice(2));
process.exit(spawnSync(process.execPath, [${JSON.stringify(vitest)}, "run"], { stdio: "inherit" }).status ?? 1);`,
  };
}

/** A test with repositories of its own, whose main holds the seed. */
const it = itWithRepos.extend<{ seeded: Landing }>({
  seeded: async ({ at }, use) => {
    const modules = join(at.dir, "node_modules");
    // Where the test of the events' words finds Vitest, from every worktree in the folder.
    symlinkSync(join(ROOT, "node_modules"), modules, "junction");
    onMain(at, seed());
    await use(at);
    rmSync(modules, { recursive: true, force: true });
  },
});

/** Puts a commit of `files` on the origin's main. */
function onMain(at: Landing, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(at.work, path)), { recursive: true });
    writeFileSync(join(at.work, path), text);
  }
  git(at.work, "add", ".");
  git(at.work, "commit", "-q", "-m", `Add ${Object.keys(files)[0]}`);
  git(at.work, "push", "-q", "origin", "main");
}

/** The delivery: main is merged into the task's branch, and the check runs on the two together. */
async function deliver(tree: string) {
  git(tree, "fetch", "-q", "origin", "main");
  git(tree, "merge", "-q", "--no-edit", "FETCH_HEAD");
  const child = spawn(process.execPath, [SCRIPT], {
    cwd: tree,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    out += text;
  });
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    err += text;
  });
  const status = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  const lines = out.split(/\r?\n/).map((line) => line.trim());
  return {
    status,
    out: `${out}${err}`,
    ran: lines
      .filter((line) => line.startsWith("ran "))
      .map((line) => line.slice("ran ".length)),
  };
}

describe("the quick check of the delivery", BESIDE, () => {
  it("runs the types, the format, the pins and the tests of the list, and no whole suite", async ({
    seeded: at,
  }) => {
    const { status, out, ran } = await deliver(
      at.task("task-a", { "a.txt": "a\n" }),
    );
    expect(status, out).toBe(0);
    expect(ran).toEqual([
      "root typecheck",
      "app typecheck",
      "root format:check",
      "app format:check",
      "root pins",
      `root test --maxWorkers=4 ${rulesOf(".").join(" ")}`,
      `app test --maxWorkers=4 ${rulesOf("app").join(" ")}`,
    ]);
    expect(rulesOf(".")).toContain(EVENT_WORDS);
    expect(out).toMatch(/quick check passed in \d+ s/);
  });

  it("fails when a listed test is gone, which Vitest would pass over", async ({
    seeded: at,
  }) => {
    const tree = at.task("task-a", { "a.txt": "a\n" });
    git(tree, "rm", "-q", "test/docs.test.ts");
    git(tree, "commit", "-q", "-m", "Remove a test");
    const { status, out, ran } = await deliver(tree);
    expect(status).not.toBe(0);
    expect(out).toContain("test/docs.test.ts");
    expect(ran).toEqual([]);
  });

  // What the runtime does with a failed check of the delivery, a new visit of `implement`, is in
  // test/runtime/own-factory.test.ts.
  it("fails for a kind of event without its words, once main is merged in", async ({
    seeded: at,
  }) => {
    const tree = at.task("task-a", {
      "src/exec/events/zebra.ts":
        'export interface ZebraPayloadMap {\n  "zebra.seen": { at: string };\n}\n',
    });
    onMain(at, { "other.txt": "somebody else's\n" });
    const { status, out } = await deliver(tree);
    expect(status).not.toBe(0);
    expect(out).toContain("zebra.seen");
  });

  it("lets through what only the whole check finds, and the landing keeps it from main", async ({
    seeded: at,
  }) => {
    const tree = at.task("task-b", { "b.txt": "b\n" });
    // The whole suite of this repository: one test that a.txt and b.txt break together.
    const whole = at.checkFile(
      "whole.cjs",
      `const { existsSync } = require("node:fs");
if (existsSync("a.txt") && existsSync("b.txt")) { console.log("sum.test: a and b"); process.exit(1); }`,
    );
    const suite = () =>
      spawnSync(process.execPath, [whole], { cwd: tree }).status;
    expect(suite()).toBe(0);
    onMain(at, { "a.txt": "a\n" });

    const delivered = await deliver(tree);
    expect(delivered.status, delivered.out).toBe(0);
    expect(suite()).toBe(1);

    const before = at.tip();
    const landed = await at.run(tree, { LAND_CHECK: CHECK, CHECK_FILE: whole });
    expect(landed.outputs?.result, landed.err).toBe("failed");
    expect(landed.outputs?.reason).toContain("sum.test: a and b");
    expect(at.tip()).toBe(before);
    expect(at.leftovers()).toEqual([]);
  });
});
