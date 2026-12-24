/**
 * The command of the time budget (`quality/time.ts`) on reports of two systems: the issue, the
 * warning and the summary name a slow file by its path in this repository, whichever system wrote
 * the report. It is the command as CI runs it, with a fake `gh`.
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
/** Slow too, so that the suite is over its time also without the file that gets the issue. */
const SECOND = "test/quality/time-ci.test.ts";
/** Over the pin of every suite, for one file and for all together; half of it is as well. */
const SECONDS = 100_000;

/** Runs `check` and `ask` on a report of two slow files, and gives all that they wrote. */
function run(suite: string, root: string) {
  const dir = temp("time");
  const report = join(dir, "report.json");
  const summary = join(dir, "summary.md");
  writeFileSync(summary, "");
  const testResults = [
    { name: SLOW, seconds: SECONDS },
    { name: SECOND, seconds: SECONDS / 2 },
  ].map(({ name, seconds }) => ({
    name: `${root}/${name}`,
    startTime: 1,
    endTime: 1 + seconds * 1000,
    assertionResults: [{ status: "passed" }],
  }));
  writeFileSync(report, JSON.stringify({ testResults }));
  const gh = fakeGh(dir, [
    { match: ["issue", "list"], stdout: "[]\n" },
    { match: ["issue", "create"], stdout: "https://example.test/issues/1\n" },
  ]);
  const time = (command: string) => {
    const ran = spawnSync(
      process.execPath,
      ["quality/time.ts", command, suite, report],
      {
        cwd: REPOSITORY,
        encoding: "utf8",
        env: { ...process.env, ...gh.env, GITHUB_STEP_SUMMARY: summary },
      },
    );
    expect(ran.status, ran.stderr).toBe(0);
    return ran.stdout;
  };
  const log = time("check");
  time("ask");
  const issues = gh
    .calls()
    .filter(({ args }) => args[1] === "create")
    .map(({ args }) => ({
      title: args[args.indexOf("--title") + 1] ?? "",
      body: args[args.indexOf("--body") + 1] ?? "",
    }));
  return { log, issues, summary: readFileSync(summary, "utf8") };
}

it("weights leaves out a file the repository does not hold, and names it", () => {
  const repo = temp("repo");
  mkdirSync(join(repo, "test", "weights"), { recursive: true });
  writeFileSync(join(repo, "test", "a.test.ts"), "");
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
  expect(
    JSON.parse(
      readFileSync(join(repo, "test", "weights", "windows.json"), "utf8"),
    ),
  ).toEqual({ "test/a.test.ts": 2 });
});

it("a file slow on two systems has one name in the issues, the warnings and the summaries", () => {
  for (const [suite, root] of [
    ["gate-windows", WINDOWS],
    ["gate-linux", LINUX],
  ] as const) {
    const { log, issues, summary } = run(suite, root);
    expect(issues.map(({ title }) => title)).toEqual([
      `Make ${SLOW} fit its time limit (${suite})`,
      `Make the suite ${suite} fit its time budget`,
    ]);
    expect(log).toContain(`::warning title=Test time, ${suite}::${SLOW}: `);
    expect(summary).toContain(`- ${SLOW}: `);
    for (const text of [log, summary, ...issues.map(({ body }) => body)]) {
      expect(text).toContain(SLOW);
      expect(text).not.toContain(root);
    }
  }
});
