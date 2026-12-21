/**
 * Sets up run-scoped scratch folders for shared fixtures and the CLI build. Workers create the
 * fixtures and build the CLI on demand. Teardown removes the generated files.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestProject } from "vitest/node";
import { newCliBuildRoot } from "./built-cli.js";

// Apple's /usr/bin/git launches the selected developer tools' Git for every call.
// Keep custom PATH entries ahead of it, including a developer's own Git.
function selectGit(path: string | undefined): void {
  if (process.platform !== "darwin" || !path) return;
  const entries = path.split(":");
  const index = entries.indexOf("/usr/bin");
  if (
    index < 0 ||
    entries.slice(0, index).some((dir) => existsSync(join(dir, "git")))
  )
    return;
  const result = spawnSync("xcrun", ["--find", "git"], {
    encoding: "utf8",
  });
  if (result.status !== 0) return;
  const git = result.stdout.trim();
  if (!git.endsWith("/bin/git") || !existsSync(git)) return;
  entries.splice(index, 0, dirname(git));
  process.env["PATH"] = entries.join(":");
}

export default function setup(project: TestProject): () => void {
  const builds = newCliBuildRoot();
  const newBuild = () => {
    project.provide("cliBuildRoot", mkdtempSync(join(builds, "run-")));
  };
  newBuild();
  // A watch rerun must rebuild from current sources and preserve any in-flight build.
  project.onTestsRerun(newBuild);
  const run = mkdtempSync(join(tmpdir(), "ofs-test-run-"));
  const path = process.env["PATH"];
  selectGit(path);
  process.env["OFS_FIXTURE_RUN"] = run;
  return () => {
    rmSync(builds, { recursive: true, force: true });
    for (const key of ["small", "large"]) {
      const ready = join(run, `${key}.ready`);
      if (existsSync(ready))
        rmSync(readFileSync(ready, "utf8"), { recursive: true, force: true });
    }
    rmSync(run, { recursive: true, force: true });
    if (path !== undefined) process.env["PATH"] = path;
    delete process.env["OFS_FIXTURE_RUN"];
  };
}
