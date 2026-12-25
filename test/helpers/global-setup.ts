/**
 * Sets up run-scoped scratch folders for shared fixtures and the CLI and benchmark builds. Workers create the
 * fixtures and build the CLI on demand. The scripted ACP agent is bundled here, at once: a test starts
 * it for almost every turn, and most of a start is loading its packages. Teardown removes the
 * generated files.
 *
 * The run's folder is also the temporary folder of every worker and of the programs it starts, so
 * what a test, passing or failing, leaves in the temporary folder goes with the run.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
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

const MOCK_AGENT = fileURLToPath(
  new URL("../harness/fixtures/mock-agent.ts", import.meta.url),
);

/** The scripted ACP agent as one file, at the path `test/harness/helpers.ts` looks for. */
function bundleMockAgent(run: string): void {
  buildSync({
    entryPoints: [MOCK_AGENT],
    outfile: join(run, "mock-agent.mjs"),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    logLevel: "warning",
  });
}

export default function setup(project: TestProject): () => void {
  const builds = newCliBuildRoot();
  const newBuild = () => {
    project.provide("testBuildRoot", mkdtempSync(join(builds, "run-")));
  };
  newBuild();
  const run = mkdtempSync(join(tmpdir(), "ofs-test-run-"));
  bundleMockAgent(run);
  // A watch rerun must rebuild from current sources and preserve any in-flight build.
  project.onTestsRerun(() => {
    newBuild();
    bundleMockAgent(run);
  });
  const path = process.env["PATH"];
  selectGit(path);
  process.env["OFS_FIXTURE_RUN"] = run;
  // The three names `os.tmpdir()` and other programs read, here and in the workers, which inherit them.
  const temp = ["TMPDIR", "TMP", "TEMP"].map(
    (name) => [name, process.env[name]] as const,
  );
  for (const [name] of temp) process.env[name] = run;
  return () => {
    if (path !== undefined) process.env["PATH"] = path;
    delete process.env["OFS_FIXTURE_RUN"];
    for (const [name, value] of temp) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(builds, { recursive: true, force: true });
    // A program a test started may still be letting go of its folder.
    rmSync(run, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  };
}
