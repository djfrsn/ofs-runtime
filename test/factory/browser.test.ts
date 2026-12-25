/**
 * The browser suite beside the review (docs/delivery.md): `factory/land/browser.mjs start`, which
 * starts it for a change of the page, and what `early.mjs` makes of its result. Both run as the
 * programs their stages run, in a repository of their own and with a fake `gh`. The factory around
 * them is in `test/runtime/own-factory-browser.test.ts`.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startCall } from "../../factory/land/browser.mjs";
import { git } from "../helpers/delivery.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import { refOf } from "../helpers/repo-again.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import {
  BROWSER_RERUN,
  browserRed,
  errorOf,
  isStart,
  listed,
  mainRan,
  mainRed,
  runUrl,
  starts,
  testNamed,
} from "./browser-forge.js";
import { red } from "./early-forge.js";
import { commitAt, requires } from "./mend-forge.js";
import { PR_URL } from "./queue-forge.js";

const script = (name: string) =>
  fileURLToPath(new URL(`../../factory/land/${name}`, import.meta.url));
const BRANCH = "ofs/t-1";

let dir = "";
let tree = "";
let base = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-browser-beside-"));
  tree = join(dir, "task");
  copyGitFixture(tree, "main with two commits", (made) => {
    git(made, "init", "-q", "-b", "task");
    git(made, "commit", "-q", "--allow-empty", "-m", "before");
    git(made, "commit", "-q", "--allow-empty", "-m", "the base");
  });
  base = refOf(tree);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The task's commit, which changes one file. */
function change(file: string): string {
  mkdirSync(dirname(join(tree, file)), { recursive: true });
  writeFileSync(join(tree, file), `${file}\n`);
  git(tree, "add", "-A");
  git(tree, "commit", "-q", "-m", "the change");
  return refOf(tree);
}

const ago = (seconds: number) =>
  new Date(Date.now() - seconds * 1000).toISOString();

/** One run of a script of `factory/land/` with the forge that `replies` play. */
function ran(
  args: string[],
  replies: readonly GhReply[],
  { visit = 1, env = {} }: { visit?: number; env?: NodeJS.ProcessEnv } = {},
) {
  const gh = shellGh(dir, [...replies, requires()]);
  const file = join(dir, `stage-${visit}.json`);
  writeFileSync(file, "");
  const run = spawnSync(process.execPath, args, {
    cwd: tree,
    encoding: "utf8",
    env: {
      ...process.env,
      ...gh.env,
      OFS_TASK_BASE: base,
      OFS_TASK_BRANCH: BRANCH,
      OFS_VISIT_STARTED_AT: ago(300),
      OFS_OUTPUTS_FILE: file,
      PULL_REQUEST: PR_URL,
      REVIEW_VERDICT: "approved",
      ...env,
    },
  });
  const outputs: unknown = JSON.parse(readFileSync(file, "utf8") || "null");
  const calls = gh.calls().map((call) => call.args);
  return { code: run.status, err: run.stderr, outputs, calls };
}

const start = (
  replies: readonly GhReply[],
  options?: { env?: NodeJS.ProcessEnv },
) => ran([script("browser.mjs"), "start"], replies, options);

/** One look of `early_result` at a commit whose required checks passed. */
const look = (
  commit: string,
  replies: readonly GhReply[],
  options?: { visit?: number; env?: NodeJS.ProcessEnv },
) => ran([script("early.mjs")], [...replies, commitAt(commit, [{}])], options);

const TITLE = "a long name";
const OTHER = "the tabs";
const LATE = { OFS_VISIT_STARTED_AT: ago(1801) };
const reruns = (calls: string[][]) =>
  calls.filter((args) => args[1] === "rerun");

describe("factory/land/browser.mjs start", () => {
  it.each(["app/src/main.tsx", "src/ui/server/http.ts", "test/browser/x.ts"])(
    "starts the browser suite on the task's branch for a change of %s",
    (file) => {
      const commit = change(file);
      const r = start([listed(commit), starts(BRANCH)]);
      expect(r.code, r.err).toBe(0);
      expect(r.outputs).toMatchObject({
        checks: "started",
        browser: "started",
      });
      expect(r.calls.filter(isStart)).toEqual([startCall(BRANCH)]);
    },
  );

  it("starts nothing and asks the forge nothing for any other change", () => {
    change("src/exec/keep.ts");
    const r = start([]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({ checks: "started", browser: "none" });
    expect(r.calls).toEqual([]);
  });

  // The stage is run again after a stop, and a visit may bring the same commit.
  it("starts no second run of a commit", () => {
    const commit = change("app/a.ts");
    const r = start([listed(commit, {}), starts(BRANCH)]);
    expect(r.outputs).toMatchObject({ browser: "started" });
    expect(r.calls.filter(isStart)).toEqual([]);
  });

  it("says why it could not start one, and the task goes on", () => {
    const commit = change("app/a.ts");
    const refused = { ...starts(BRANCH), stderr: "HTTP 403\n", exitCode: 1 };
    const r = start([listed(commit), refused]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toEqual({
      checks: "started",
      browser: "failed",
      reason: "HTTP 403",
    });
  });
});

describe("factory/land/early.mjs, for a change of the page", () => {
  it("goes on when the browser tests passed", () => {
    const commit = change("app/a.ts");
    const r = look(commit, [listed(commit, { how: "success" })]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({
      result: "deliver",
      checks: "green",
      browser: { state: "green", run: runUrl },
    });
  });

  it("asks nothing about the browser suite for any other change", () => {
    const commit = change("src/exec/keep.ts");
    const r = look(commit, [listed(commit, { how: "failure" })]);
    expect(r.outputs).toMatchObject({ result: "deliver", checks: "green" });
    expect(r.outputs).not.toHaveProperty("browser");
  });

  it("has the failed jobs run again once, waits, and then sends the failed test and its error back", () => {
    const commit = change("app/a.ts");
    const main = mainRan([{ commit: base, how: "success" }]);
    const first = look(commit, [
      ...browserRed(commit, [TITLE]),
      main,
      { match: BROWSER_RERUN },
    ]);
    expect(first.code, first.err).toBe(75);
    expect(first.outputs).toEqual({
      waiting:
        "early checks: a failed job runs again: browser-tests (2), failed; test-browser, failed",
    });
    expect(reruns(first.calls)).toEqual([BROWSER_RERUN]);

    const second = look(commit, [
      ...browserRed(commit, [TITLE], { attempt: 2 }),
      main,
    ]);
    expect(second.code, second.err).toBe(0);
    expect(second.outputs).toMatchObject({
      result: "implement",
      checks: "green",
      browser: {
        state: "red",
        run: runUrl,
        tests: [
          {
            test: testNamed(TITLE),
            error: `${errorOf(TITLE)}\n    at a line`,
          },
        ],
        rerun: ["browser-tests (2): failed", "test-browser: failed"],
      },
    });
    expect(reruns(second.calls)).toEqual([]);

    // The implementer returns the commit unchanged: the verdict decides, and the record says so.
    const again = look(
      commit,
      [...browserRed(commit, [TITLE], { attempt: 2 }), main],
      { visit: 2 },
    );
    expect(again.outputs).toMatchObject({
      result: "deliver",
      browser: {
        state: "red",
        reason: expect.stringContaining("sent back for its checks before"),
      },
    });
  });
});

describe("factory/land/early.mjs, for a browser test that main fails too", () => {
  it("does not send a task back for a test that is red on main where the branch stands", () => {
    const commit = change("app/a.ts");
    const r = look(commit, [
      ...browserRed(commit, [TITLE]),
      ...mainRed(base, [TITLE, OTHER]),
    ]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({
      result: "deliver",
      browser: {
        state: "main",
        reason: `main fails these browser tests too, at ${base.slice(0, 12)}, where the branch stands, so they are not this change's: ${testNamed(TITLE)}`,
      },
    });
    expect(reruns(r.calls)).toEqual([]);
  });

  it("sends back only what main does not fail, and names the rest", () => {
    const commit = change("app/a.ts");
    const forge = browserRed(commit, [TITLE, OTHER], { attempt: 2 });
    const r = look(commit, [...forge, ...mainRed(base, [OTHER])]);
    expect(r.outputs).toMatchObject({
      result: "implement",
      browser: {
        state: "red",
        reason: expect.stringContaining(
          `main fails these too, at ${base.slice(0, 12)}: ${testNamed(OTHER)}`,
        ),
        tests: [{ test: testNamed(TITLE) }],
      },
    });
  });

  // Main's newest commits are not on the branch: what they break or mend says nothing here.
  it("compares with the newest run of main that the branch holds", () => {
    const before = git(tree, "rev-parse", "HEAD~1");
    const commit = change("app/a.ts");
    const [, ...parts] = mainRed(before, [TITLE]);
    const newer = { commit: "f".repeat(40), how: "success" } as const;
    const older = { commit: before, how: "failure" } as const;
    // The one of main's newest commit comes first in the list, so the branch's own is the second.
    const runs = mainRan([newer, older]);
    const shifted = parts.map((reply) => ({
      ...reply,
      match: reply.match.map((word) => word.replace(/\b71\b/, "70")),
    }));
    const r = look(commit, [...browserRed(commit, [TITLE]), runs, ...shifted]);
    expect(r.outputs).toMatchObject({
      result: "deliver",
      browser: {
        state: "main",
        reason: expect.stringContaining(before.slice(0, 12)),
      },
    });
  });
});

describe("factory/land/early.mjs, for a browser run without a result", () => {
  it("names a part that was cut off or left no report, with the end of its output", () => {
    const commit = change("app/a.ts");
    const main = mainRan([{ commit: base, how: "success" }]);
    const cut = { attempt: 2, how: "cancelled" } as const;
    const r = look(commit, [...browserRed(commit, [TITLE], cut), main]);
    expect(r.outputs).toMatchObject({
      result: "implement",
      browser: {
        tests: [
          {
            test: "browser-tests (2): cut off by the forge after 29 min (cancelled)",
            error: "No space left",
          },
        ],
      },
    });
    const none = look(commit, [
      ...browserRed(commit, [], { attempt: 2 }),
      main,
    ]);
    expect(none.outputs).toMatchObject({
      browser: {
        tests: [{ test: "browser-tests (2): failed", error: "No space left" }],
      },
    });
  });

  it("waits for the browser run within the limit, and after it goes on and says what is missing", () => {
    const commit = change("app/a.ts");
    const short = commit.slice(0, 12);
    const running = [listed(commit, {})];
    const waits = look(commit, running);
    expect(waits.code, waits.err).toBe(75);
    expect(waits.outputs).toEqual({
      waiting: `early checks: the browser run of ${short} has not ended`,
    });
    const late = look(commit, running, { env: LATE });
    expect(late.code, late.err).toBe(0);
    expect(late.outputs).toMatchObject({
      result: "deliver",
      checks: "green",
      browser: {
        state: "missing",
        reason: `the browser run was not waited for after 1800 seconds: the browser run of ${short} has not ended`,
      },
    });
  });

  it("does not wait for a run that was never started", () => {
    const commit = change("app/a.ts");
    expect(look(commit, [listed(commit)]).outputs).toMatchObject({
      result: "deliver",
      browser: {
        state: "missing",
        reason: expect.stringContaining("no browser run"),
      },
    });
    // The forge's list can be a moment behind a review that took seconds.
    const env = { OFS_VISIT_STARTED_AT: ago(5) };
    expect(look(commit, [listed(commit)], { env }).code).toBe(75);
  });

  it("does not hold a task that goes back anyway, and gives it a result that is there", () => {
    const commit = change("app/a.ts");
    const env = { REVIEW_VERDICT: "changes_requested" };
    const running = look(commit, [listed(commit, {})], { env });
    expect(running.code, running.err).toBe(0);
    expect(running.outputs).toMatchObject({
      result: "implement",
      browser: { state: "missing" },
    });
    const main = mainRan([{ commit: base, how: "success" }]);
    const failed = look(commit, [...browserRed(commit, [TITLE]), main], {
      env,
    });
    expect(failed.outputs).toMatchObject({
      result: "implement",
      browser: { state: "red", tests: [{ test: testNamed(TITLE) }] },
    });
    expect(reruns(failed.calls)).toEqual([]);
    // The same when the required checks send it back.
    const checks = ran(
      [script("early.mjs")],
      [...red(commit, undefined, "failure")],
      { env },
    );
    expect(checks.outputs).toMatchObject({
      result: "implement",
      checks: "red",
      browser: { state: "missing" },
    });
  });
});
