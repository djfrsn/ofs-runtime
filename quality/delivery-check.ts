/**
 * The quick check of this factory's delivery (the stage `deliver` in factory/factory.yaml), on the
 * branch with main merged in: the types and the format of every package, the pins, and the tests
 * that hold the whole repository to a rule (quality/repository-rules.ts). It finds in seconds what
 * mostly breaks between two changes, and proves nothing about behaviour: the whole check
 * (`npm run check`) runs before the review and again at the landing.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { posix } from "node:path";
import type { Package } from "./moved-tests.ts";
import { rulesOf } from "./repository-rules.ts";

/** How many test files run at once: with it the check fits the weight factory.yaml gives it. */
const WORKERS = "--maxWorkers=4";
const PACKAGES: readonly Package[] = [".", "app", "ui"];

function npm(name: Package, ...args: string[]): void {
  const where = name === "." ? [] : ["--prefix", name];
  const run = spawnSync("npm", [...where, ...args], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}

const began = Date.now();
// Vitest passes over a path that matches nothing while another one matches. The paths are named
// as the list writes them, with `/` on Windows too.
const gone = PACKAGES.flatMap((name) =>
  rulesOf(name).map((file) => posix.join(name, file)),
).filter((file) => !existsSync(file));
if (gone.length > 0)
  throw new Error(
    `quality/repository-rules.ts names tests that are not there: ${gone.join(", ")}`,
  );

for (const name of PACKAGES) npm(name, "run", "typecheck");
for (const name of PACKAGES) npm(name, "run", "format:check");
npm(".", "run", "pins");
// `suite` alone: the root's other project runs the tests of test/ui a second time.
npm(".", "test", "--", "--project=suite", WORKERS, ...rulesOf("."));
for (const name of ["app", "ui"] as const)
  npm(name, "test", "--", WORKERS, ...rulesOf(name));

const seconds = Math.round((Date.now() - began) / 1000);
console.log(
  `the delivery's quick check passed in ${seconds} s; the landing runs the whole check`,
);
