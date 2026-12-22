/**
 * Which files each project of vitest.config.ts runs. A project that takes over the root's
 * `include` runs the whole suite a second time and still passes, so nothing else would show it;
 * and two copies of a test that owns a folder (test/cli/packed.test.ts) then break each other.
 */
import { spawnSync } from "node:child_process";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const VITEST = fileURLToPath(
  new URL("../../node_modules/vitest/vitest.mjs", import.meta.url),
);

const Listed = z.array(z.object({ file: z.string(), projectName: z.string() }));

/** The files Vitest would run, by project, as paths from the repository's root. */
function listedFiles(): Map<string, string[]> {
  const list = spawnSync(
    process.execPath,
    [VITEST, "list", "--filesOnly", "--json"],
    { cwd: ROOT, encoding: "utf8" },
  );
  expect(list.status, list.stderr).toBe(0);
  const byProject = new Map<string, string[]>();
  for (const { file, projectName } of Listed.parse(JSON.parse(list.stdout))) {
    const path = relative(ROOT, file).replaceAll("\\", "/");
    byProject.set(projectName, [...(byProject.get(projectName) ?? []), path]);
  }
  return byProject;
}

describe("the projects of the suite", () => {
  it("run every test once, and only the server's tests again on the new server", () => {
    const files = listedFiles();
    expect([...files.keys()].toSorted()).toEqual(["next-server", "suite"]);
    const suite = files.get("suite") ?? [];
    expect(new Set(suite).size).toBe(suite.length);
    expect(suite).toContain("test/cli/packed.test.ts");
    // Two files of test/ui test no server: one is of the command, one reads the source.
    const serverTests = suite.filter(
      (file) =>
        file.startsWith("test/ui/") &&
        !["test/ui/cli.test.ts", "test/ui/imports.test.ts"].includes(file),
    );
    expect(serverTests).toContain("test/ui/server.test.ts");
    expect((files.get("next-server") ?? []).toSorted()).toEqual(
      serverTests.toSorted(),
    );
  });
});
