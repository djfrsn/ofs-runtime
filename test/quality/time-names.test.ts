/**
 * What a run of CI says of the time of its tests (`quality/time.ts`), on reports of two systems:
 * the log and the summary name a slow file by its path in this repository, whichever system wrote the
 * report, and no time asks the forge for anything. It is the command as CI runs it, with a fake `gh`.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { git } from "../helpers/delivery.js";
import { fakeGh } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));
const WINDOWS = "D:/a/ofs-runtime/ofs-runtime";
const LINUX = "/home/runner/work/ofs-runtime/ofs-runtime";
const SLOW = "test/quality/time.test.ts";
/** Longer than any suite ever took. */
const SECONDS = 100_000;

/** Runs `check` on a report of one slow file: all that it wrote, and asked of the forge. */
function run(suite: string, root: string) {
  const dir = temp("time");
  const report = join(dir, "report.json");
  const summary = join(dir, "summary.md");
  writeFileSync(summary, "");
  const slow = {
    name: `${root}/${SLOW}`,
    startTime: 1,
    endTime: 1 + SECONDS * 1000,
    assertionResults: [{ status: "passed" }],
  };
  writeFileSync(report, JSON.stringify({ testResults: [slow] }));
  const gh = fakeGh(dir, []);
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["quality/time.ts", "check", suite, report],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: { ...process.env, ...gh.env, GITHUB_STEP_SUMMARY: summary },
    },
  );
  expect(status, stderr).toBe(0);
  return {
    log: stdout,
    summary: readFileSync(summary, "utf8"),
    calls: gh.calls(),
  };
}

it("weights leaves out a file the repository does not hold, names it, and keeps the time of a file newer than the run", () => {
  const repo = temp("repo");
  mkdirSync(join(repo, "test", "weights"), { recursive: true });
  writeFileSync(join(repo, "test", "a.test.ts"), "");
  writeFileSync(join(repo, "test", "newer.test.ts"), "");
  const weights = join(repo, "test", "weights", "windows.json");
  const before = { "test/gone.test.ts": 9, "test/newer.test.ts": 30 };
  writeFileSync(weights, JSON.stringify(before));
  git(repo, "init", "--quiet");
  git(repo, "add", ".");
  const result = (name: string) => ({
    name: `${WINDOWS}/${name}`,
    startTime: 1,
    endTime: 2001,
    assertionResults: [{ status: "passed" }],
  });
  const testResults = ["test/a.test.ts", "test/gone.test.ts"].map(result);
  writeFileSync(join(repo, "report.json"), JSON.stringify({ testResults }));
  const ran = spawnSync(
    process.execPath,
    [join(REPOSITORY, "quality", "time.ts"), "weights", "report.json"],
    { cwd: repo, encoding: "utf8" },
  );
  expect(ran.status, ran.stderr).toBe(0);
  expect(ran.stderr).toContain(`${WINDOWS}/test/gone.test.ts`);
  expect(JSON.parse(readFileSync(weights, "utf8"))).toEqual({
    "test/a.test.ts": 2,
    "test/newer.test.ts": 30,
  });
});

it.each([
  [WINDOWS, "app-windows.json"],
  [LINUX, "app-linux.json"],
])("weights of the page's tests in %s go to %s", (root, file) => {
  const repo = temp("repo");
  const weights = join(repo, "test", "weights");
  mkdirSync(weights, { recursive: true });
  mkdirSync(join(repo, "app", "src"), { recursive: true });
  writeFileSync(join(repo, "app", "src", "a.test.tsx"), "");
  git(repo, "init", "--quiet");
  git(repo, "add", ".");
  const result = {
    name: `${root}/app/src/a.test.tsx`,
    startTime: 1,
    endTime: 2001,
    assertionResults: [{ status: "passed" }],
  };
  const report = JSON.stringify({ testResults: [result] });
  writeFileSync(join(repo, "report.json"), report);
  const ran = spawnSync(
    process.execPath,
    [join(REPOSITORY, "quality", "time.ts"), "weights", "report.json"],
    { cwd: repo, encoding: "utf8" },
  );
  expect(ran.status, ran.stderr).toBe(0);
  expect(JSON.parse(readFileSync(join(weights, file), "utf8"))).toEqual({
    "app/src/a.test.tsx": 2,
  });
});

it("AC1: tests that take longer than ever are shown in the log and the summary, by one name on both systems, and ask for nothing", () => {
  for (const [suite, root] of [
    ["gate-windows", WINDOWS],
    ["gate-linux", LINUX],
  ] as const) {
    const { log, summary, calls } = run(suite, root);
    expect(calls).toEqual([]);
    expect(log).not.toContain("::warning");
    for (const text of [log, summary]) {
      expect(text).toContain("All files added up: 100000.0 s");
      expect(text).toContain(`100000.0 s  ${SLOW}`);
      expect(text).not.toContain(root);
    }
  }
});
