/**
 * This repository's short check of a landing (`LAND_MOVED_CHECK` in factory/factory.yaml): the whole
 * gate passed on this change on an earlier tip of main, and main moved since. It runs the type
 * checks, and the tests that name a file either side changed. The landing gives it the two lists of
 * files, and runs it in the worktree of the gate that passed, so the packages are installed.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { scopeOf } from "./checkpoint-scope.ts";
import { type Package, testsNaming } from "./moved-tests.ts";

const Moved = z.object({
  base: z.array(z.string()),
  change: z.array(z.string()),
});

/** The landing's own settings are not the tests' to read. */
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("LAND_")),
);

function npm(...args: string[]): void {
  const run = spawnSync("npm", args, {
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}

const inPackage = (name: Package) => (name === "." ? [] : ["--prefix", name]);

const list = process.env["LAND_MOVED_FILES"];
if (!list)
  throw new Error(
    "LAND_MOVED_FILES is not set; run this as the LAND_MOVED_CHECK of a landing",
  );
const { base, change } = Moved.parse(JSON.parse(readFileSync(list, "utf8")));
const changed = [...new Set([...base, ...change])];
const scope = scopeOf(changed);

for (const name of ["ui", "app", "."] as const)
  if (name !== "ui" || scope === "ui" || scope === "both")
    npm(...inPackage(name), "run", "typecheck");

const tracked = execFileSync(
  "git",
  ["ls-files", "-z", "--", "*.test.ts", "*.test.tsx"],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
)
  .split("\0")
  .filter(Boolean);
const tests = testsNaming(
  new Map(tracked.map((file) => [file, readFileSync(file, "utf8")])),
  changed,
);
// It reads the documents without naming each, as the checkpoint knows too.
const DOCS = "test/docs.test.ts";
if (
  changed.some((file) => file.startsWith("docs/") || file === "README.md") &&
  !tests["."].includes(DOCS)
)
  tests["."].push(DOCS);

for (const name of [".", "app", "ui"] as const) {
  const files = tests[name].map((file) =>
    name === "." ? file : file.slice(name.length + 1),
  );
  if (files.length > 0) npm(...inPackage(name), "test", "--", ...files);
}
const count = Object.values(tests).flat().length;
console.log(
  `the type checks and ${count} test files passed: those that name one of ${changed.length} files main and the change touched`,
);
