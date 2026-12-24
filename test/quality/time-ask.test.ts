/**
 * What `node quality/time.ts ask` writes on the forge when a file is over its limit and issues are
 * open already: one issue for a file however many suites it is slow in, and none for a suite that
 * is over only because of such files. It is the command as CI runs it, in a scratch repository
 * with pins of its own, on a forge that is a list of issues behind a fake `gh`.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { git } from "../helpers/delivery.js";
import { fakeGh } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const COMMAND = fileURLToPath(
  new URL("../../quality/time.ts", import.meta.url),
);
const CI = "github-actions[bot]";
const RUN = "https://example.test/runs/1";
const SLOW = "test/slow.test.ts";
const OTHERS = ["test/a.test.ts", "test/b.test.ts", "test/c.test.ts"] as const;
const pin = (fileSeconds: number) => ({
  job: "tests",
  margin: 0.25,
  fileSeconds,
  totalSeconds: 100,
});
const PINS = {
  jobs: {},
  suites: {
    "gate-linux": pin(30),
    "gate-windows": pin(40),
    browser: pin(30),
  },
};

interface Comment {
  login: string;
  body: string;
}
interface Issue {
  title: string;
  body: string;
  url: string;
  comments: Comment[];
}

/** The value a call of `gh` was given for a flag. */
function after(args: readonly string[], flag: string): string {
  return args[args.indexOf(flag) + 1] ?? "";
}

/** What the command writes is added to the issues, so a second run finds what the first one left. */
function forge() {
  const repo = temp("repo");
  mkdirSync(join(repo, "test"));
  mkdirSync(join(repo, "quality", "pins"), { recursive: true });
  for (const file of [SLOW, ...OTHERS]) writeFileSync(join(repo, file), "");
  const pins = join(repo, "quality", "pins", "time.json");
  writeFileSync(pins, JSON.stringify(PINS));
  git(repo, "init", "--quiet");
  git(repo, "add", ".");
  const issues: Issue[] = [];
  let next = 1;

  const ask = (suite: string, seconds: Readonly<Record<string, number>>) => {
    const testResults = Object.entries(seconds).map(([name, took]) => ({
      name: `/work/repo/${name}`,
      startTime: 1,
      endTime: 1 + took * 1000,
      assertionResults: [{ status: "passed" }],
    }));
    writeFileSync(join(repo, "report.json"), JSON.stringify({ testResults }));
    const url = `https://example.test/owner/repo/issues/${next}`;
    const listed = issues.map(({ title, body, url: at }) => ({
      title,
      body,
      url: at,
    }));
    const gh = fakeGh(temp("gh"), [
      { match: ["issue", "list"], stdout: `${JSON.stringify(listed)}\n` },
      { match: ["issue", "create"], stdout: `${url}\n` },
      { match: ["issue", "comment"], stdout: `${url}#issuecomment-1\n` },
      ...issues.map((issue) => ({
        match: [
          "api",
          "--paginate",
          `repos${new URL(issue.url).pathname}/comments`,
        ],
        stdout: issue.comments
          .map((comment) => `${JSON.stringify(comment)}\n`)
          .join(""),
      })),
    ]);
    const ran = spawnSync(
      process.execPath,
      [COMMAND, "ask", suite, "report.json"],
      {
        cwd: repo,
        encoding: "utf8",
        env: { ...process.env, ...gh.env, RUN_URL: RUN },
      },
    );
    expect(ran.status, ran.stderr).toBe(0);
    const calls = gh.calls().map(({ args }) => args);
    const opened: Issue[] = calls
      .filter((args) => args[1] === "create")
      .map((args) => ({
        title: after(args, "--title"),
        body: after(args, "--body"),
        url,
        comments: [],
      }));
    const written = calls
      .filter((args) => args[1] === "comment")
      .map((args) => ({ on: args[2] ?? "", body: after(args, "--body") }));
    // The newest first, as `gh issue list` gives them.
    issues.unshift(...opened);
    next += opened.length;
    for (const { on, body } of written) {
      issues
        .find((issue) => issue.url === on)
        ?.comments.push({ login: CI, body });
    }
    return { opened, written, log: ran.stdout };
  };
  return { issues, ask };
}

/** A forge with the issue that a run of Linux opened for the slow file, and that issue. */
function withOpenIssue() {
  const { issues, ask } = forge();
  ask("gate-linux", { [SLOW]: 35 });
  const [issue] = issues;
  if (issue === undefined) throw new Error("the first run opened no issue");
  return { issues, ask, issue };
}

describe("a file over its limit", () => {
  it("AC4: with no open issue for it, gets one", () => {
    const { opened, written } = forge().ask("gate-linux", { [SLOW]: 35 });
    expect(opened.map(({ title }) => title)).toEqual([
      `Make ${SLOW} fit its time limit (gate-linux)`,
    ]);
    expect(opened[0]?.body).toContain("took 35.0 s in the suite `gate-linux`");
    expect(written).toEqual([]);
  });

  it("AC4: an open issue for another file does not stand in its way", () => {
    const { ask } = withOpenIssue();
    const { opened } = ask("gate-windows", { [OTHERS[0]]: 45 });
    expect(opened.map(({ title }) => title)).toEqual([
      `Make ${OTHERS[0]} fit its time limit (gate-windows)`,
    ]);
  });

  it("AC1, AC2: with an open issue from another suite, gets one comment there, and nothing in later runs", () => {
    const { ask, issue } = withOpenIssue();
    const { opened, written } = ask("gate-windows", { [SLOW]: 45.5 });
    expect(opened).toEqual([]);
    expect(written.map(({ on }) => on)).toEqual([issue.url]);
    for (const part of [SLOW, "`gate-windows`", "45.5 s", "40 s", RUN])
      expect(written[0]?.body).toContain(part);

    for (const suite of ["gate-linux", "gate-windows"]) {
      const again = ask(suite, { [SLOW]: 50 });
      expect(again.opened).toEqual([]);
      expect(again.written).toEqual([]);
    }
  });

  it("AC1: is told of on its open issue also when a slower file gets an issue in the same run", () => {
    const { ask, issue } = withOpenIssue();
    const { opened, written } = ask("gate-windows", {
      [SLOW]: 41,
      [OTHERS[0]]: 45,
    });
    expect(opened).toHaveLength(1);
    expect(opened[0]?.title).toContain(OTHERS[0]);
    expect(written.map(({ on }) => on)).toEqual([issue.url]);
  });

  it("is not kept off its issue by a comment that CI did not write", () => {
    const { ask, issue } = withOpenIssue();
    const { written } = ask("gate-windows", { [SLOW]: 45 });
    issue.comments = [{ login: "somebody", body: written[0]?.body ?? "" }];
    expect(ask("gate-windows", { [SLOW]: 45 }).written).toHaveLength(1);
  });
});

describe("AC5: an issue whose title or text a person changed", () => {
  it("is still the file's issue under any title", () => {
    const { ask, issue } = withOpenIssue();
    issue.title = "The slow test, see also the notes of Monday";
    const linux = ask("gate-linux", { [SLOW]: 35 });
    expect(linux.opened).toEqual([]);
    expect(linux.written).toEqual([]);
    const windows = ask("gate-windows", { [SLOW]: 45 });
    expect(windows.opened).toEqual([]);
    expect(windows.written.map(({ on }) => on)).toEqual([issue.url]);
  });

  it("is found by its title when the text has no line of CI, as in issues from before there was one", () => {
    const { ask, issue } = withOpenIssue();
    issue.body = `The test file ${SLOW} is slow.`;
    const { opened, written } = ask("gate-windows", { [SLOW]: 45 });
    expect(opened).toEqual([]);
    expect(written).toHaveLength(1);
  });

  it("is no longer the file's when both are changed, and another is opened", () => {
    const { ask, issue } = withOpenIssue();
    issue.title = `${SLOW} is slow`;
    issue.body = `The test file ${SLOW} is slow.`;
    expect(ask("gate-linux", { [SLOW]: 35 }).opened).toHaveLength(1);
  });
});

describe("AC3: a suite over its whole time", () => {
  it("gets no issue when it is inside it with the file at its limit", () => {
    const { ask } = withOpenIssue();
    // 110 s, and exactly the budget of 100 s with the slow file at 30 s.
    const { opened, log } = ask("gate-linux", {
      [SLOW]: 40,
      [OTHERS[0]]: 25,
      [OTHERS[1]]: 25,
      [OTHERS[2]]: 20,
    });
    expect(opened).toEqual([]);
    expect(log).toContain("No issue for the suite gate-linux");
    expect(log).toContain(SLOW);
  });

  it("gets no issue beside the one that the same run opens for the file", () => {
    const { opened } = forge().ask("gate-linux", {
      [SLOW]: 80,
      [OTHERS[0]]: 29,
    });
    expect(opened.map(({ title }) => title)).toEqual([
      `Make ${SLOW} fit its time limit (gate-linux)`,
    ]);
  });

  it("gets one when it is over all the same, which names the file as worked on elsewhere", () => {
    const { ask, issue } = withOpenIssue();
    const { opened } = ask("gate-linux", {
      [SLOW]: 40,
      [OTHERS[0]]: 25,
      [OTHERS[1]]: 25,
      [OTHERS[2]]: 21,
    });
    expect(opened.map(({ title }) => title)).toEqual([
      "Make the suite gate-linux fit its time budget",
    ]);
    const body = opened[0]?.body ?? "";
    expect(body).toContain("being worked on in open issues of their own");
    expect(body).toContain(`- \`${SLOW}\`: ${issue.url}`);
    // The list of the files to make faster holds the others and not this one.
    const list = body.split("```")[1] ?? "";
    for (const file of OTHERS) expect(list).toContain(file);
    expect(list).not.toContain(SLOW);
  });

  it("gets one as before when no file has an open issue", () => {
    const { opened } = forge().ask("gate-linux", {
      [SLOW]: 30,
      [OTHERS[0]]: 30,
      [OTHERS[1]]: 30,
      [OTHERS[2]]: 30,
    });
    expect(opened.map(({ title }) => title)).toEqual([
      "Make the suite gate-linux fit its time budget",
    ]);
    expect(opened[0]?.body).not.toContain("open issues of their own");
  });
});
