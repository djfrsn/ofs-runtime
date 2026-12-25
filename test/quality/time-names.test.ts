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
import { type GhReply, fakeGh } from "../helpers/fake-gh.js";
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

/** This run and the nine finished ones of main before it, as the forge lists them. */
const RUNS = Array.from({ length: 10 }, (_, index) => ({
  id: 10 - index,
  event: "push",
  status: index === 0 ? "in_progress" : "completed",
  created_at: `2026-01-01T${20 - index}:00:00Z`,
  html_url: `https://example.test/runs/${10 - index}`,
}));

/**
 * Runs `check` and `ask` on a report of two slow files, which every run of main kept too, and
 * gives all that they wrote. `instead` are answers of the forge that differ from the usual ones.
 */
function run(suite: string, root: string, instead: readonly GhReply[] = []) {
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
  const text = JSON.stringify({ testResults });
  writeFileSync(report, text);
  const listed = RUNS.map((of) => `${JSON.stringify(of)}\n`).join("");
  const gh = fakeGh(dir, [
    ...instead,
    { match: ["api", "--paginate"], stdout: "" },
    { match: ["api"], stdout: listed },
    {
      match: ["run", "download"],
      download: { name: "vitest-report.json", text },
    },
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
        env: {
          ...process.env,
          ...gh.env,
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_RUN_ID: "10",
        },
      },
    );
    expect(ran.status, ran.stderr).toBe(0);
    return ran.stdout;
  };
  const log = time("check");
  const asked = time("ask");
  const issues = gh
    .calls()
    .filter(({ args }) => args[1] === "create")
    .map(({ args }) => ({
      title: args[args.indexOf("--title") + 1] ?? "",
      body: args[args.indexOf("--body") + 1] ?? "",
    }));
  return { log, asked, issues, summary: readFileSync(summary, "utf8") };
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
    expect(log.match(/One run opens no issue/g)).toHaveLength(3);
    expect(summary).toContain(`- ${SLOW}: `);
    expect(summary).toMatch(
      /- Read the reports of 10 runs of main in \d+\.\d s\n/,
    );
    for (const text of [log, summary, ...issues.map(({ body }) => body)]) {
      expect(text).toContain(SLOW);
      expect(text).not.toContain(root);
    }
  }
});

it("with reports that are gone or malformed, ask names them, counts the rest and ends with success", () => {
  const { asked, issues, summary } = run("gate-linux", LINUX, [
    { match: ["run", "download", "9"], stderr: "gone\n", exitCode: 1 },
    {
      match: ["run", "download", "8"],
      download: { name: "vitest-report.json", text: "half a rep" },
    },
  ]);
  expect(issues).toEqual([]);
  for (const text of [asked, summary]) {
    expect(text).toContain(
      "Left out: vitest-report-gate-linux of https://example.test/runs/9: gone",
    );
    expect(text).toContain(
      "Left out: vitest-report-gate-linux of https://example.test/runs/8: the report is not JSON",
    );
  }
  expect(asked).toContain(
    "No issue for the suite gate-linux: 8 runs of main count, and it takes 10",
  );
});

it("with closed issues that cannot be read, ask opens none, says so and ends with success", () => {
  const { asked, issues, summary } = run("gate-linux", LINUX, [
    { match: ["api", "--paginate"], stderr: "HTTP 503\n", exitCode: 1 },
  ]);
  expect(issues).toEqual([]);
  expect(summary).toContain("- Asking for test time, gate-linux, stopped: ");
  expect(asked).toContain("::warning title=Asking for test time, gate-linux::");
  expect(asked).toContain("state=closed");
});
