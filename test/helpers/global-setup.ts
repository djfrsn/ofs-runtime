/**
 * Sets up run-scoped scratch folders for shared fixtures and the CLI and benchmark builds. Workers create the
 * fixtures and build the CLI on demand. The scripted ACP agent is bundled here, at once: a test starts
 * it for almost every turn, and most of a start is loading its packages. Teardown removes the
 * generated files.
 */
import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statfsSync,
} from "node:fs";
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

const MEMORY = "/dev/shm";
const ENOUGH = 4 * 1024 ** 3;

/**
 * A folder in memory for the temporary files of the run, on a Linux machine that has room for them.
 * Every home of a test has databases, and SQLite waits for the disk each time one is made or
 * closed; no test is about a disk that loses power. A container often has 64 MB here: too few.
 */
function memoryFolder(): string | undefined {
  if (process.platform !== "linux" || process.env["TMPDIR"]) return undefined;
  try {
    accessSync(MEMORY, constants.W_OK);
    const { bavail, bsize } = statfsSync(MEMORY);
    if (bavail * bsize < ENOUGH) return undefined;
    return mkdtempSync(join(MEMORY, "ofs-"));
  } catch {
    return undefined;
  }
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
  const memory = memoryFolder();
  if (memory !== undefined) process.env["TMPDIR"] = memory;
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
  return () => {
    rmSync(builds, { recursive: true, force: true });
    const ready = join(run, "small.ready");
    if (existsSync(ready))
      rmSync(readFileSync(ready, "utf8"), { recursive: true, force: true });
    rmSync(run, { recursive: true, force: true });
    if (memory !== undefined) {
      rmSync(memory, { recursive: true, force: true });
      delete process.env["TMPDIR"];
    }
    if (path !== undefined) process.env["PATH"] = path;
    delete process.env["OFS_FIXTURE_RUN"];
  };
}
