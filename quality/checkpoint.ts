/** Fast feedback before review. No decision here can discharge the whole gate. */
import { spawnSync } from "node:child_process";

import { checkpointScope } from "./checkpoint-scope.ts";
import { refusal, withoutGroup } from "./test-groups.ts";

function npm(...args: string[]): void {
  const result = spawnSync("npm", args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const scope = checkpointScope(process.cwd(), process.env["OFS_TASK_BASE"]);
console.log(
  `Implementation checkpoint (${scope}). The whole gate is still required.`,
);
// First, because it takes no time (docs/quality.md, "A test file names its group").
const ungrouped = withoutGroup(process.cwd(), process.env["OFS_TASK_BASE"]);
if (ungrouped === undefined)
  console.log(
    "No base to compare with: the groups of new tests are not looked at.",
  );
else if (ungrouped.length > 0) {
  console.error(refusal(ungrouped));
  process.exit(1);
}
if (scope === "docs") npm("test", "--", "test/docs.test.ts");
if (scope === "runtime" || scope === "both") npm("run", "typecheck");
if (scope === "app" || scope === "both")
  npm("--prefix", "app", "run", "typecheck");
