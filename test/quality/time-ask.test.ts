/**
 * What `node quality/time.ts ask` writes on the forge for ten runs of main, when a file is over its
 * limit and issues are open or closed already: one issue for a file however many suites it is slow
 * in, none for a suite that is over only because of such files, and none for runs from before a
 * fix. The forge is a list of issues behind a fake `gh`. How the runs are fetched is in
 * time-history.test.ts, and the command as CI runs it in time-names.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { askForTime } from "../../quality/time-ask.ts";
import type { Suite } from "../../quality/time-budget.ts";
import type { MainRun } from "../../quality/time-median.ts";
import { useTemp } from "../runtime/helpers.js";
import { shellGh } from "../helpers/fake-gh-shell.js";

const temp = useTemp();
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
  "gate-linux": pin(30),
  "gate-windows": pin(40),
  browser: pin(30),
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
interface Closed {
  title: string;
  body: string;
  closed_at: string;
}
/** What each file of a run took. */
type Seconds = Readonly<Record<string, number>>;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The value a call of `gh` was given for a flag. */
function after(args: readonly string[], flag: string): string {
  return args[args.indexOf(flag) + 1] ?? "";
}

/** When a run started: number 0 is the present one, and each other an hour before the last. */
function startOf(run: number): string {
  return new Date(Date.UTC(2026, 0, 2, 12 - run)).toISOString();
}

function runsOf(each: readonly Seconds[]): MainRun[] {
  return each.map((files, index) => ({
    url: `https://example.test/runs/${index + 1}`,
    started: startOf(index),
    spans: Object.entries(files).map(([name, seconds]) => ({ name, seconds })),
  }));
}

/** So many runs that took the same. */
function same(count: number, files: Seconds): Seconds[] {
  return Array.from({ length: count }, () => files);
}

function jsonLines(values: readonly (Comment | Closed)[]): string {
  return values.map((value) => `${JSON.stringify(value)}\n`).join("");
}

/** What is written is added to the issues, so a second run finds what the first one left. */
function forge() {
  const issues: Issue[] = [];
  const closed: Closed[] = [];
  let next = 1;

  /** Asks after runs that took this, the present one first. */
  const askRuns = (suite: Suite, each: readonly Seconds[]) => {
    const url = `https://example.test/owner/repo/issues/${next}`;
    const listed = issues.map(({ title, body, url: at }) => ({
      title,
      body,
      url: at,
    }));
    const gh = shellGh(temp("gh"), [
      { match: ["issue", "list"], stdout: `${JSON.stringify(listed)}\n` },
      { match: ["issue", "create"], stdout: `${url}\n` },
      { match: ["issue", "comment"], stdout: `${url}#issuecomment-1\n` },
      ...issues.map((issue) => ({
        match: [
          "api",
          "--paginate",
          `repos${new URL(issue.url).pathname}/comments`,
        ],
        stdout: jsonLines(issue.comments),
      })),
      // The closed issues are the only other thing that is read page by page.
      { match: ["api", "--paginate"], stdout: jsonLines(closed) },
    ]);
    for (const [name, value] of Object.entries(gh.env)) vi.stubEnv(name, value);
    vi.stubEnv("RUN_URL", RUN);
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    askForTime(suite, runsOf(each), PINS[suite]);
    const log = spy.mock.calls.flat().join("\n");
    spy.mockRestore();
    vi.unstubAllEnvs();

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
    return { opened, written, log, calls };
  };
  /** Asks after ten runs that all took this. */
  const ask = (suite: Suite, files: Seconds) => askRuns(suite, same(10, files));
  return { issues, closed, ask, askRuns };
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
    expect(opened[0]?.body).toContain(
      `In the suite \`gate-linux\` the test file \`${SLOW}\` took 35.0 s`,
    );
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

    for (const suite of ["gate-linux", "gate-windows"] as const) {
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

  it("gets one as before when no file has an open issue, and only one while that is open", () => {
    const { ask } = forge();
    const files = {
      [SLOW]: 30,
      [OTHERS[0]]: 30,
      [OTHERS[1]]: 30,
      [OTHERS[2]]: 30,
    };
    const { opened } = ask("gate-linux", files);
    expect(opened.map(({ title }) => title)).toEqual([
      "Make the suite gate-linux fit its time budget",
    ]);
    expect(opened[0]?.body).not.toContain("open issues of their own");
    const again = ask("gate-linux", files);
    expect(again.opened).toEqual([]);
    expect(again.log).toContain("Already asked: Make the suite gate-linux");
  });
});

describe("the median of ten runs of main", () => {
  it("over a file's limit opens an issue that says it, the lowest, the highest and the runs", () => {
    const took = [31, 50, 20, 37, 35, 36, 36, 29, 70, 41];
    const { opened } = forge().askRuns(
      "gate-linux",
      took.map((seconds) => ({ [SLOW]: seconds })),
    );
    expect(opened.map(({ title }) => title)).toEqual([
      `Make ${SLOW} fit its time limit (gate-linux)`,
    ]);
    const body = opened[0]?.body ?? "";
    expect(body).toContain(
      "36.0 s, the median of 10 runs of main (lowest 20.0 s, highest 70.0 s), and one file may take 30 s",
    );
    for (const [index, seconds] of took.entries()) {
      expect(body).toContain(
        `- ${startOf(index)}: ${seconds.toFixed(1)} s, https://example.test/runs/${index + 1}\n`,
      );
    }
  });

  it("inside the limits opens none for a present run that is over both", () => {
    const { opened, calls } = forge().askRuns("gate-linux", [
      { [SLOW]: 190 },
      ...same(9, { [SLOW]: 20 }),
    ]);
    expect(opened).toEqual([]);
    expect(calls.map((args) => args[0])).toEqual(["api"]);
  });

  it("over a suite's budget opens an issue that says it, and lists the slowest files by theirs", () => {
    // In the present run `b` is the slowest, and by the median it is the fastest.
    const each = Array.from({ length: 10 }, (_, index) => ({
      [OTHERS[0]]: 29,
      [OTHERS[1]]: index === 0 ? 100 : 20,
      [OTHERS[2]]: 28 - index,
      [SLOW]: 30,
    }));
    const { opened } = forge().askRuns("gate-linux", each);
    expect(opened.map(({ title }) => title)).toEqual([
      "Make the suite gate-linux fit its time budget",
    ]);
    const body = opened[0]?.body ?? "";
    expect(body).toContain(
      "102.5 s, the median of 10 runs of main (lowest 98.0 s, highest 187.0 s), pinned 100 s",
    );
    expect(body.split("```")[1]?.split("\n")).toEqual([
      "text",
      `   30.0 s  ${SLOW}`,
      `   29.0 s  ${OTHERS[0]}`,
      `   23.5 s  ${OTHERS[2]}`,
      `   20.0 s  ${OTHERS[1]}`,
      "",
    ]);
  });

  it("is not taken of nine: no issue, and the output says how many count", () => {
    const { opened, log } = forge().askRuns(
      "gate-linux",
      same(9, { [SLOW]: 200 }),
    );
    expect(opened).toEqual([]);
    expect(log).toContain(
      "No issue for the suite gate-linux: 9 runs of main count, and it takes 10",
    );
    expect(log).toContain(
      `No issue for ${SLOW}, over its limit in this run: 9 runs of main count, and it takes 10`,
    );
  });

  it("is not taken of none: the forge is not asked, and the output says so", () => {
    const { log, calls } = forge().askRuns("gate-linux", []);
    expect(calls).toEqual([]);
    expect(log).toContain("0 runs of main count");
  });
});

describe("a closed issue", () => {
  /** Over the budget of the suite, with no file over its own limit. */
  const files = {
    [SLOW]: 29,
    [OTHERS[0]]: 29,
    [OTHERS[1]]: 29,
    [OTHERS[2]]: 29,
  };

  it("of the suite's total takes out the runs from before it was closed", () => {
    const { closed, ask } = forge();
    // At the moment the fourth run started: the three younger ones count.
    closed.push({
      title: "Make the suite gate-linux fit its time budget",
      body: "",
      closed_at: startOf(3),
    });
    const { opened, log, calls } = ask("gate-linux", files);
    expect(opened).toEqual([]);
    expect(log).toContain(
      "No issue for the suite gate-linux: 3 runs of main count",
    );
    // What is asked of the forge reaches back to the oldest of the runs.
    expect(calls[0]?.[2]).toContain(
      `state=closed&labels=factory&since=${startOf(9)}`,
    );
  });

  it("of another suite, or older than the ten runs, takes out none", () => {
    const { closed, ask } = forge();
    closed.push(
      {
        title: "Make the suite gate-windows fit its time budget",
        body: "",
        closed_at: startOf(0),
      },
      {
        title: "Make the suite gate-linux fit its time budget",
        body: "",
        closed_at: startOf(10),
      },
    );
    expect(ask("gate-linux", files).opened).toHaveLength(1);
  });

  it("of a file keeps the suite from being asked for because of the runs before that fix", () => {
    const { closed, askRuns } = forge();
    // Fixed between the present run and the one before it: 146 s became 86 s.
    const rest = { [OTHERS[0]]: 28, [OTHERS[1]]: 28 };
    const each = [{ ...rest, [SLOW]: 30 }, ...same(9, { ...rest, [SLOW]: 90 })];
    closed.push({
      title: `Make ${SLOW} fit its time limit (gate-linux)`,
      body: "",
      closed_at: startOf(1),
    });
    const { opened, log } = askRuns("gate-linux", each);
    expect(opened).toEqual([]);
    expect(log).toContain("No issue for the suite gate-linux (146.0 s");
    expect(log).toContain(`at their limit: ${SLOW}`);

    // A suite that is over also with that file at its limit is asked for all the same.
    const more = each.map((took) => ({ ...took, [OTHERS[2]]: 28 }));
    expect(
      askRuns("gate-linux", more).opened.map(({ title }) => title),
    ).toEqual(["Make the suite gate-linux fit its time budget"]);
  });

  it("of a file takes out its runs from before, and no other file's", () => {
    const { closed, ask } = forge();
    closed.push({
      title: "A title that a person changed",
      body: `<!-- over its time limit: ${SLOW} (gate-windows) -->`,
      closed_at: startOf(6),
    });
    const { opened, log } = ask("gate-linux", { [SLOW]: 45, [OTHERS[0]]: 35 });
    expect(opened.map(({ title }) => title)).toEqual([
      `Make ${OTHERS[0]} fit its time limit (gate-linux)`,
    ]);
    expect(log).toContain(
      `No issue for ${SLOW}, over its limit in this run: 6 runs of main count`,
    );
  });
});
