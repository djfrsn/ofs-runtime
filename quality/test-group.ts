/**
 * Runs the tests of one group, in both packages: `npm run test:group data`. The files are named to
 * Vitest, which with its own `--tags-filter` loads every file of the suite to find the few.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { type Group, GROUPS } from "../factory/land/groups.mjs";
import { filesOf } from "./test-groups.ts";

const isGroup = (name: string): name is Group => Object.hasOwn(GROUPS, name);

const group = process.argv[2] ?? "";
if (!isGroup(group)) {
  console.error(
    `usage: npm run test:group <${Object.keys(GROUPS).join(" | ")}>`,
  );
  process.exit(2);
}

const all = filesOf(process.cwd(), group);
const inApp = (file: string) => file.startsWith("app/");
const suites = [
  { cwd: ".", files: all.filter((file) => !inApp(file)) },
  {
    cwd: "app",
    files: all.filter(inApp).map((file) => file.slice("app/".length)),
  },
];
let failed = false;
for (const { cwd, files } of suites) {
  if (files.length === 0) continue;
  // Vitest itself and not npm: the shell npm needs on Windows cuts a line this long.
  const vitest = join("node_modules", "vitest", "vitest.mjs");
  const run = spawnSync(process.execPath, [vitest, "run", ...files], {
    cwd,
    stdio: "inherit",
  });
  if (run.error) throw run.error;
  failed ||= run.status !== 0;
}
process.exitCode = failed ? 1 : 0;
