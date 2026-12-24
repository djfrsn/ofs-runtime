/**
 * The quick check of this factory's delivery (quality/delivery-check.ts): what it runs, what it
 * finds on a branch that main was merged into, and that what it does not find is stopped at the
 * landing by the whole check. The repository is a small one with stand-ins for the scripts; the
 * events, their words and the test that holds them together are this repository's own.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { z } from "zod";
import { REPOSITORY_RULES, rulesOf } from "../../quality/repository-rules.ts";
import {
  CHECK,
  git,
  type Landing,
  makeLanding,
} from "../factory/direct-repos.js";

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
  const says = (script: string) =>
    `node -e "console.log('ran', ...process.argv.slice(1))" -- ${name} ${script}`;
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
    "ui/package.json": manifest("ui"),
    "vitest.config.mjs": `export default { test: { include: ["${EVENT_WORDS}"] } };\n`,
    // Of the tests it is given it runs the one that is real.
    "words.cjs": `const { spawnSync } = require("node:child_process");
console.log("ran root test", ...process.argv.slice(2));
process.exit(spawnSync(process.execPath, [${JSON.stringify(vitest)}, "run"], { stdio: "inherit" }).status ?? 1);`,
  };
}

let dir = "";
let at: Landing;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-delivery-check-"));
  at = makeLanding(dir);
  // Where the test of the events' words finds Vitest, from every worktree in `dir`.
  symlinkSync(
    join(ROOT, "node_modules"),
    join(dir, "node_modules"),
    "junction",
  );
  onMain(seed());
});
afterEach(() => {
  rmSync(join(dir, "node_modules"), { recursive: true, force: true });
  at.cleanUp();
});

/** Puts a commit of `files` on the origin's main. */
function onMain(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(at.work, path)), { recursive: true });
    writeFileSync(join(at.work, path), text);
  }
  git(at.work, "add", ".");
  git(at.work, "commit", "-q", "-m", `Add ${Object.keys(files)[0]}`);
  git(at.work, "push", "-q", "origin", "main");
}

/** The delivery: main is merged into the task's branch, and the check runs on the two together. */
function deliver(tree: string) {
  git(tree, "fetch", "-q", "origin", "main");
  git(tree, "merge", "-q", "--no-edit", "FETCH_HEAD");
  const ran = spawnSync(process.execPath, [SCRIPT], {
    cwd: tree,
    encoding: "utf8",
    env: process.env,
  });
  const out = z.string().parse(ran.stdout);
  const lines = out.split(/\r?\n/).map((line) => line.trim());
  return {
    status: ran.status,
    out: `${out}${ran.stderr}`,
    ran: lines
      .filter((line) => line.startsWith("ran "))
      .map((line) => line.slice("ran ".length)),
  };
}

it("runs the types, the format, the pins and the tests of the list, and no whole suite", () => {
  const { status, out, ran } = deliver(at.task("task-a", { "a.txt": "a\n" }));
  expect(status, out).toBe(0);
  expect(ran).toEqual([
    "root typecheck",
    "app typecheck",
    "ui typecheck",
    "root format:check",
    "app format:check",
    "ui format:check",
    "root pins",
    `root test --project=suite --maxWorkers=4 ${rulesOf(".").join(" ")}`,
    `app test --maxWorkers=4 ${rulesOf("app").join(" ")}`,
    `ui test --maxWorkers=4 ${rulesOf("ui").join(" ")}`,
  ]);
  expect(rulesOf(".")).toContain(EVENT_WORDS);
  expect(out).toMatch(/quick check passed in \d+ s/);
});

it("fails when a listed test is gone, which Vitest would pass over", () => {
  const tree = at.task("task-a", { "a.txt": "a\n" });
  git(tree, "rm", "-q", "test/docs.test.ts");
  git(tree, "commit", "-q", "-m", "Remove a test");
  const { status, out, ran } = deliver(tree);
  expect(status).not.toBe(0);
  expect(out).toContain("test/docs.test.ts");
  expect(ran).toEqual([]);
});

// What the runtime does with a failed check of the delivery, a new visit of `implement`, is in
// test/runtime/own-factory.test.ts.
it("fails for a kind of event without its words, once main is merged in", () => {
  const tree = at.task("task-a", {
    "src/exec/events/zebra.ts":
      'export interface ZebraPayloadMap {\n  "zebra.seen": { at: string };\n}\n',
  });
  onMain({ "other.txt": "somebody else's\n" });
  const { status, out } = deliver(tree);
  expect(status).not.toBe(0);
  expect(out).toContain("zebra.seen");
});

it("lets through what only the whole check finds, and the landing keeps it from main", async () => {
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
  onMain({ "a.txt": "a\n" });

  const delivered = deliver(tree);
  expect(delivered.status, delivered.out).toBe(0);
  expect(suite()).toBe(1);

  const before = at.tip();
  const landed = await at.run(tree, { LAND_CHECK: CHECK, CHECK_FILE: whole });
  expect(landed.outputs?.result, landed.err).toBe("failed");
  expect(landed.outputs?.reason).toContain("sum.test: a and b");
  expect(at.tip()).toBe(before);
  expect(at.leftovers()).toEqual([]);
});
