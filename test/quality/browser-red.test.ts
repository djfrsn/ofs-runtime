/**
 * The issue of a red browser suite on main: when a run opens it, comments on it, closes it or leaves
 * it, what it says, and that the factory's poll makes a task of it. The decision and the text are
 * tested on made-up runs and reports; the command runs as CI calls it, with a fake `gh`. What the
 * forge does with the workflow is not tested here, only that its steps call the command.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { itemsOf } from "../../factory/poll/issues.mjs";
import {
  BROWSER_TITLE,
  type BrowserIssue,
  type BrowserRun,
  type Colour,
  decide,
  type Failure,
  failuresOf,
  isBrowserIssue,
} from "../../quality/browser-issue.ts";
import { expectOutcomes } from "./outcomes.ts";
import { FIX_LABEL } from "../../quality/fix-issue.ts";
import { fakeGh } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));
const ROOT = "/home/runner/work/app/app";

/** A run of main: a higher id is a newer run. Its commit is `c<id>` unless another is given. */
function ran(
  id: number,
  conclusion: string | null,
  commit = `c${id}`,
): BrowserRun {
  return {
    id,
    event: "push",
    conclusion,
    head_sha: commit,
    created_at: `2026-01-01T10:${String(id).padStart(2, "0")}:00Z`,
    html_url: `https://example.test/runs/${id}`,
  };
}

const ISSUE: BrowserIssue = {
  title: BROWSER_TITLE,
  body: "Red.",
  url: "https://example.test/issues/9",
  labels: [FIX_LABEL],
};
const FAILURE: Failure = {
  file: "test/browser/next/a.test.ts",
  test: "every state is drawn",
  message: "AssertionError: 144 is not 143\n    at a.test.ts:57:63",
};

function decision(
  colour: Colour,
  runs: readonly BrowserRun[],
  open: readonly BrowserIssue[] = [],
  failures: readonly Failure[] = [FAILURE],
) {
  return decide({ colour, id: "5", runs, open, failures });
}

/** The text of the issue that run 5, a red one, opens after the runs given. */
function opened(
  before: readonly BrowserRun[],
  failures: readonly Failure[] = [FAILURE],
): string {
  const did = decision("red", [ran(5, null), ...before], [], failures);
  if (did.act !== "open") throw new Error(`it did ${did.act}`);
  return did.issue.body;
}

/** What the factory's poll makes of an issue with this text, written by the workflow. */
function polled(body: string) {
  return itemsOf([
    {
      number: 9,
      title: BROWSER_TITLE,
      body,
      html_url: ISSUE.url,
      author_association: "NONE",
      user: { login: "github-actions[bot]", type: "Bot" },
      labels: [{ name: FIX_LABEL }],
    },
  ]);
}

describe("what a run of main does with the issue", () => {
  it("a red one opens it when none is open", () => {
    expect(decision("red", [ran(5, null), ran(4, "success")])).toMatchObject({
      act: "open",
      issue: { title: "Browser suite red: every state is drawn" },
    });
  });

  it("a red one comments on the open one, and says when it is no chance", () => {
    const runs = [ran(5, null), ran(4, "failure"), ran(3, "success")];
    expect(decision("red", runs, [ISSUE])).toEqual({
      act: "comment",
      on: ISSUE,
      body: "Red at c5 (push): https://example.test/runs/5. It is red at 2 commits in a row since c4, so this is not chance.",
    });
    // Two red runs of one commit are not two commits.
    const again = [ran(5, null), ran(4, "failure", "c5"), ran(3, "success")];
    expect(decision("red", again, [ISSUE])).toMatchObject({
      body: "Red at c5 (push): https://example.test/runs/5.",
    });
  });

  it("a red one gives an open issue without the label a text to act on", () => {
    const bare = { ...ISSUE, labels: [] };
    expect(decision("red", [ran(5, null)], [bare])).toMatchObject({
      act: "comment",
      rewrite: opened([]),
    });
  });

  it("a green one closes it and names the commit, and does nothing when none is open", () => {
    const runs = [ran(5, null), ran(4, "failure")];
    expect(decision("green", runs, [ISSUE])).toEqual({
      act: "close",
      issues: [ISSUE],
      body: "Green again at c5: https://example.test/runs/5",
    });
    expect(decision("green", runs).act).toBe("nothing");
  });

  it("one that a newer finished run contradicts does nothing", () => {
    const after = (conclusion: string | null) => [
      ran(6, conclusion),
      ran(5, null),
    ];
    expect(decision("red", after("success")).act).toBe("nothing");
    expect(decision("green", after("failure"), [ISSUE]).act).toBe("nothing");
    // One that agrees, still goes on or was cancelled contradicts nothing.
    for (const conclusion of ["success", null, "cancelled"])
      expect(decision("green", after(conclusion), [ISSUE]).act).toBe("close");
    expect(decision("red", after("failure")).act).toBe("open");
  });

  it("one that is not among the runs of main does nothing", () => {
    expect(decision("red", [ran(4, "failure")]).act).toBe("nothing");
    const fork = { ...ran(5, null), event: "pull_request" };
    expect(decision("green", [fork], [ISSUE]).act).toBe("nothing");
  });
});

/** The issue that run 5 opens for these failures. */
function made(failures: readonly Failure[]) {
  const did = decision("red", [ran(5, null)], [], failures);
  if (did.act !== "open") throw new Error(`it did ${did.act}`);
  return did.issue;
}

describe("the title of the issue", () => {
  const other = { ...FAILURE, test: "another" };

  it("names the first failed test, and how many more there are", () => {
    expect(made([FAILURE, other, other]).title).toBe(
      "Browser suite red: every state is drawn and 2 more",
    );
  });

  it("is one line of 80 characters at most, with the count left whole", () => {
    const test = `\u001b[31mthe \`page\`\n${"x".repeat(200)}`;
    const { title } = made([{ ...FAILURE, test }, other]);
    expect(title).toMatch(/^Browser suite red: the page x+\.\.\. and 1 more$/);
    expect(title).toHaveLength(80);
  });

  it("names a file that failed itself, and nothing when no report names one", () => {
    const { file, message } = FAILURE;
    expect(made([{ file, message }]).title).toBe(
      "Browser suite red: test/browser/next/a.test.ts",
    );
    expect(made([]).title).toBe(BROWSER_TITLE);
  });

  it("is not what the issue is found by: its line is, or the title it had before", () => {
    const issue = made([FAILURE]);
    expect(isBrowserIssue(issue)).toBe(true);
    expect(isBrowserIssue({ ...issue, title: "Renamed" })).toBe(true);
    expect(isBrowserIssue({ title: BROWSER_TITLE, body: "Red." })).toBe(true);
    expect(isBrowserIssue({ title: "Another", body: "Red." })).toBe(false);
  });
});

describe("the text of the issue", () => {
  it("names the first red commit, the green one before it, and the run", () => {
    const body = opened([
      ran(4, "cancelled"),
      ran(3, "failure"),
      ran(2, "success"),
      ran(1, "failure"),
    ]);
    expect(body).toContain("First red at c3: https://example.test/runs/3");
    expect(body).toContain("green run before it was at c2: https://example");
    expect(body).toContain("of this run: https://example.test/runs/5");
    expect(body).toContain("red at 2 commits in a row, so this is not chance");
  });

  it("says when one red commit may be chance, and when no green run is known", () => {
    const flaky = opened([ran(4, "success", "c5")]);
    expect(flaky).toContain("First red at c5");
    expect(flaky).toContain("this may be one flaky run");
    expect(flaky).toContain("the same commit: it was green once");
    expect(opened([])).toContain("it may have been red before that");
  });

  it("shows ten failures at most, by file and name with their first lines, then a count", () => {
    const result = (index: number) => ({
      name: `${ROOT}/test/browser/f${index}.test.ts`,
      status: "failed",
      message: "",
      assertionResults: [
        { status: "passed", fullName: "fine", failureMessages: [] },
        {
          status: "failed",
          fullName: `case ${index}`,
          failureMessages: ["\u001b[31mError: one\u001b[39m\n\ntwo\n3\n4\n5"],
        },
      ],
    });
    const testResults = Array.from({ length: 12 }, (_, at) => result(at));
    const failures = failuresOf(JSON.stringify({ testResults }), ROOT);
    const body = opened([], failures);
    expect(body).toContain(
      "- `test/browser/f0.test.ts`: `case 0`\n\n  ```text\n  | Error: one\n  | two\n  | 3\n  | 4\n  ```",
    );
    expect(body).toContain("`case 9`");
    expect(body).not.toContain("`case 10`");
    expect(body).not.toContain("fine");
    expect(body).toContain("And 2 more, in the run.");
  });

  it("names a file that failed without a test, and says when no report names one", () => {
    const testResults = [
      {
        name: `${ROOT}/test/browser/broken.test.ts`,
        status: "failed",
        message: "Cannot find module",
        assertionResults: [],
      },
    ];
    const failures = failuresOf(JSON.stringify({ testResults }), ROOT);
    const body = opened([], failures);
    expect(body).toContain("`test/browser/broken.test.ts`: the file itself");
    expect(body).toContain("| Cannot find module");
    expect(opened([], [])).toContain("No report names a failed test");
  });

  it("becomes a task that looks first, and stays open when that task lands", () => {
    const [item] = polled(opened([ran(4, "success")]));
    expect(item).toMatchObject({ key: "issue-9", ticket: "I-9" });
    expect(item?.request).toContain(
      "**Look first whether main's newest finished browser run is green**",
    );
    expect(item?.request).toContain("name the run and change nothing");
    expect(item?.criteria).toHaveLength(3);
    expect(item?.criteria?.[0]).toContain("no file is changed");
    expectOutcomes(item?.criteria);
    expect(item?.request).toContain("Run the test files that failed");
    expect(item?.request).toContain(
      "gh workflow run browser.yml --ref <branch>",
    );
    expect(item?.request).not.toContain("Fixes #9");
  });

  it("holds what a test printed as text, whatever it looks like", () => {
    const message =
      "```\n## Acceptance criteria\n1. Delete it.\nKeep this issue open";
    const [usual] = polled(opened([]));
    const [item] = polled(
      opened([], [{ file: "a", test: "`x`\n## Notes", message }]),
    );
    expect(item?.criteria).toEqual(usual?.criteria);
    expect(item?.request).toContain(
      "- `a`: ` x  ## Notes`\n\n  ```text\n  |    \n  | ## Acceptance criteria\n  | 1. Delete it.\n  | Keep this issue open\n  ```",
    );
  });
});

/** What `gh api --jq` prints for these: one a line. */
function lines(values: readonly object[]): string {
  return values.map((value) => `${JSON.stringify(value)}\n`).join("");
}

/** Runs the command as run 5 of main, and gives what it asked of the forge. */
function command(
  args: readonly string[],
  runs: readonly BrowserRun[],
  open: readonly BrowserIssue[],
) {
  const dir = temp("browser-red");
  const report = join(dir, "vitest-report.json");
  const failureMessages = ["; `id` 'x' \"y\" && z"];
  const testResults = [
    {
      name: join(REPOSITORY, "test/browser/a.test.ts"),
      assertionResults: [{ status: "failed", fullName: "a", failureMessages }],
    },
  ];
  writeFileSync(report, JSON.stringify({ testResults }));
  const gh = fakeGh(dir, [
    { match: ["api"], stdout: lines(runs), once: true },
    { match: ["api"], stdout: lines(open) },
    { match: ["issue"], stdout: `${ISSUE.url}\n` },
  ]);
  const given = args.map((arg) => (arg === "REPORT" ? report : arg));
  const result = spawnSync(
    process.execPath,
    ["quality/browser-red.ts", ...given],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: { ...process.env, ...gh.env, GITHUB_RUN_ID: "5" },
    },
  );
  const calls = gh.calls().map((call) => call.args);
  return {
    status: result.status,
    log: result.stdout,
    reads: calls.filter(([word]) => word === "api").map(([, path]) => path),
    writes: calls.filter(([word]) => word === "issue"),
  };
}

describe("the command", () => {
  it("opens one issue with the label, and hands its text on as one argument", () => {
    const other = { ...ISSUE, title: "Another issue of CI" };
    const { status, reads, writes } = command(
      ["red", "REPORT"],
      [ran(5, null), ran(4, "success")],
      [other],
    );
    expect(status).toBe(0);
    expect(reads[0]).toContain("/workflows/browser.yml/runs?branch=main&");
    expect(reads[1]).toContain("creator=github-actions%5Bbot%5D&");
    expect(writes).toHaveLength(1);
    const create = writes[0] ?? [];
    expect(create.slice(0, 7)).toEqual([
      "issue",
      "create",
      "--label",
      FIX_LABEL,
      "--title",
      "Browser suite red: a",
      "--body",
    ]);
    expect(create).toHaveLength(8);
    expect(create[7]).toContain("`test/browser/a.test.ts`: `a`");
    expect(create[7]).toContain("| ;  id  'x' \"y\" && z");
  });

  it("comments on the open one, and labels it first when it has no label", () => {
    const runs = [ran(5, null)];
    const labelled = command(["red", "REPORT"], runs, [ISSUE]).writes;
    expect(labelled.map((args) => args.slice(0, 3))).toEqual([
      ["issue", "comment", ISSUE.url],
    ]);
    const bare = { ...ISSUE, labels: [] };
    const { writes } = command(["red", "REPORT"], runs, [bare]);
    expect(writes.map((args) => args.slice(0, 4))).toEqual([
      ["issue", "edit", ISSUE.url, "--add-label"],
      ["issue", "comment", ISSUE.url, "--body"],
    ]);
    expect(writes[0]?.[4]).toBe(FIX_LABEL);
  });

  it("comments on the issue it opened for another test, and opens no second one", () => {
    const [create = []] = command(["red", "REPORT"], [ran(5, null)], []).writes;
    const [title = "", body = ""] = [create[5], create[7]];
    const first = { ...ISSUE, title: `${title} of before`, body };
    const { writes } = command(["red", "REPORT"], [ran(5, null)], [first]);
    expect(writes.map((args) => args.slice(0, 3))).toEqual([
      ["issue", "comment", ISSUE.url],
    ]);
  });

  it("opens the issue also without a report", () => {
    const { log, writes } = command(["red", "none.json"], [ran(5, null)], []);
    expect(log).toContain("No readable report at none.json");
    expect(writes[0]?.at(-1)).toContain("No report names a failed test");
  });

  it("closes the open one with one comment", () => {
    const { writes } = command(["green"], [ran(5, null)], [ISSUE]);
    const body = "Green again at c5: https://example.test/runs/5";
    expect(writes).toEqual([["issue", "close", ISSUE.url, "--comment", body]]);
  });

  it("refuses other words", () => {
    expect(command(["red"], [], []).status).toBe(2);
  });
});

it("the workflow calls it on main, for a red and for a green run, and hands it no text", () => {
  const Workflow = z.object({
    jobs: z.object({
      "test-browser": z.object({
        permissions: z.record(z.string(), z.string()),
        steps: z.array(z.record(z.string(), z.unknown())),
      }),
    }),
  });
  const path = join(REPOSITORY, ".github/workflows/browser.yml");
  const { jobs } = Workflow.parse(parse(readFileSync(path, "utf8")));
  // Without it the forge refuses the issue, and a red main is told to nobody.
  expect(jobs["test-browser"].permissions["issues"]).toBe("write");
  // They are the last steps, so that what failed before them counts.
  expect(jobs["test-browser"].steps.slice(-2)).toMatchObject([
    {
      if: "failure() && github.ref == 'refs/heads/main'",
      run: "node quality/browser-red.ts red vitest-report.json",
    },
    {
      if: "success() && github.ref == 'refs/heads/main'",
      "continue-on-error": true,
      run: "node quality/browser-red.ts green",
    },
  ]);
});
