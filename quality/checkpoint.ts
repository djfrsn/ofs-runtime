/** Fast feedback before review. No decision here can discharge the delivery gate. */
import { spawnSync } from "node:child_process";

import { checkpointScope } from "./checkpoint-scope.ts";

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
  `Implementation checkpoint (${scope}). The delivery gate is still required.`,
);
if (scope === "docs") npm("test", "--", "test/docs.test.ts");
if (scope === "runtime" || scope === "both") npm("run", "typecheck");
if (scope === "ui" || scope === "both")
  npm("--prefix", "ui", "run", "typecheck");
if (scope === "app" || scope === "both")
  npm("--prefix", "app", "run", "typecheck");
