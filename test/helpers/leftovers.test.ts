/**
 * A run of the suite leaves nothing in the machine's temporary folder, whether its tests pass or
 * fail (docs/quality.md, "What a run leaves behind"). A run of its own, on a file whose tests clean
 * up nothing, with a temporary folder in place of the machine's.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

it.each([
  ["pass", 0],
  ["fail", 1],
])("a run whose tests %s leaves no folder (AC6)", (leaves, code) => {
  const machine = join(temp("machine"), "tmp");
  mkdirSync(machine);
  // Not the variables this run's own Vitest gave this worker.
  const inherited = Object.entries(process.env).filter(
    ([name]) => !/^(?:VITEST|OFS_FIXTURE_RUN|NODE_V8_COVERAGE)/.test(name),
  );
  const ran = spawnSync(
    process.execPath,
    [
      join(ROOT, "node_modules", "vitest", "vitest.mjs"),
      "run",
      "--config",
      join(ROOT, "test", "helpers", "fixtures", "leaves.config.ts"),
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...Object.fromEntries(inherited),
        TMPDIR: machine,
        TMP: machine,
        TEMP: machine,
        LEAVES: leaves,
      },
    },
  );
  const said = `${ran.stdout}${ran.stderr}`;
  expect(said).toMatch(leaves === "pass" ? /1 passed/ : /1 failed/);
  expect(ran.status, said).toBe(code);
  expect(readdirSync(machine)).toEqual([]);
});
