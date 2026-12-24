/**
 * `factory/land/early.mjs`, run as the program the stage `early_result` runs, in a repository of
 * its own and with a fake `gh`: what the checks of the reviewed commit said, and where the task
 * goes. The factory around it is in `test/runtime/own-factory-early.test.ts`.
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
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { git } from "../helpers/delivery.js";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import { FAILED_JOB, FAILED_LINE, JOBS, logs, red } from "./early-forge.js";
import { commitAt, type Reported, requires, runOf } from "./mend-forge.js";
import { PR_URL, pull } from "./queue-forge.js";

const SCRIPT = fileURLToPath(
  new URL("../../factory/land/early.mjs", import.meta.url),
);

let dir = "";
let tree = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-early-"));
  tree = join(dir, "task");
  mkdirSync(tree);
  git(tree, "init", "-q", "-b", "task");
  commit();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A new commit in the task's worktree. */
function commit(): string {
  git(tree, "commit", "-q", "--allow-empty", "-m", "the change");
  return git(tree, "rev-parse", "HEAD");
}
const head = () => git(tree, "rev-parse", "HEAD");

/** A time `seconds` ago, by the clock the script reads. */
const ago = (seconds: number) =>
  new Date(Date.now() - seconds * 1000).toISOString();

/** One run of the script in visit `visit`, with the review's verdict. */
function look(
  verdict: "approved" | "changes_requested",
  replies: readonly GhReply[],
  options: { visit?: number; env?: NodeJS.ProcessEnv; rules?: GhReply } = {},
) {
  // `replies` first: a forge that is down answers the rules with an error too.
  const gh = fakeGh(dir, [...replies, options.rules ?? requires()]);
  const file = join(dir, `early_result-${options.visit ?? 1}.json`);
  writeFileSync(file, "");
  const ran = spawnSync(process.execPath, [SCRIPT], {
    cwd: tree,
    encoding: "utf8",
    env: {
      ...process.env,
      ...gh.env,
      PULL_REQUEST: PR_URL,
      REVIEW_VERDICT: verdict,
      EARLY_LIMIT_SECONDS: "1800",
      OFS_VISIT_STARTED_AT: ago(60),
      OFS_OUTPUTS_FILE: file,
      ...options.env,
    },
  });
  const text = readFileSync(file, "utf8");
  const outputs: unknown = text === "" ? undefined : JSON.parse(text);
  return { code: ran.status, err: ran.stderr, outputs, calls: gh.calls() };
}

const RUNNING: Reported[] = [{ running: true }];
const LATE = { OFS_VISIT_STARTED_AT: ago(1801) };

describe("factory/land/early.mjs", () => {
  it.each([
    ["approved", "deliver"],
    ["changes_requested", "implement"],
  ] as const)(
    "goes where the review says when the checks passed: %s",
    (verdict, result) => {
      const r = look(verdict, [commitAt(head(), [{}])]);
      expect(r.code, r.err).toBe(0);
      expect(r.outputs).toMatchObject({
        result,
        review: { verdict, findings: [] },
        checks: "green",
        commit: head(),
      });
      // A `verdict` at the top is what the control room reads as a review.
      expect(r.outputs).not.toHaveProperty("verdict");
    },
  );

  it.each(["approved", "changes_requested"] as const)(
    "sends failed checks back with the jobs and the end of their output: %s",
    (verdict) => {
      const r = look(verdict, red(head()));
      expect(r.code, r.err).toBe(0);
      expect(r.outputs).toMatchObject({
        result: "implement",
        review: { verdict },
        checks: "red",
        failedJobs: [FAILED_JOB, "test"],
        logs: [{ job: FAILED_JOB, tail: ["line 0", FAILED_LINE] }],
      });
    },
  );

  it("keeps the last lines of a long output", () => {
    const r = look("approved", [
      commitAt(head(), [{ how: "FAILURE" }]),
      commitAt("main", [{}]),
      runOf(head(), 1, "failure"),
      JOBS,
      logs(500),
    ]);
    const text = JSON.stringify(r.outputs);
    expect(text).toContain(FAILED_LINE);
    expect(text).toContain("line 499");
    expect(text).not.toContain("line 400");
  });

  it("still sends failed checks back when their output cannot be read", () => {
    const r = look("approved", red(head()).slice(0, 2));
    expect(r.outputs).toMatchObject({
      result: "implement",
      checks: "red",
      failedJobs: ["test"],
      logs: [
        { tail: [expect.stringContaining("failed jobs could not be read")] },
      ],
    });
  });

  it("waits while the checks run, or their run has not ended, whatever the review said", () => {
    const failedButGoesOn: Reported[] = [{ how: "FAILURE", runGoesOn: true }];
    for (const checks of [RUNNING, failedButGoesOn]) {
      const r = look("changes_requested", [commitAt(head(), checks)]);
      expect(r.code, r.err).toBe(75);
      expect(r.outputs).toEqual({
        waiting: `early checks: the required checks of ${head().slice(0, 12)} have not ended`,
      });
    }
  });

  it.each([
    ["approved", "deliver"],
    ["changes_requested", "implement"],
  ] as const)(
    "goes on with the verdict alone when the limit has passed, and says so: %s",
    (verdict, result) => {
      const r = look(verdict, [commitAt(head(), RUNNING)], { env: LATE });
      expect(r.code, r.err).toBe(0);
      expect(r.outputs).toMatchObject({
        result,
        checks: "unused",
        reason: expect.stringContaining(
          "the checks were not waited for after 1800 seconds",
        ),
      });
    },
  );

  it("uses a result that is there when it looks after the limit", () => {
    const r = look("approved", red(head()), { env: LATE });
    expect(r.outputs).toMatchObject({ result: "implement", checks: "red" });
  });
});

describe("factory/land/early.mjs, when a result does not count", () => {
  it("does not use the result of an older commit", () => {
    const older = red(head());
    const reviewed = commit();
    const forge = [...older, commitAt(reviewed, []), pull({ head: reviewed })];
    const r = look("approved", forge);
    expect(r.code, r.err).toBe(75);
    expect(JSON.stringify(r.outputs)).toContain(reviewed.slice(0, 12));
    expect(look("approved", forge, { env: LATE }).outputs).toMatchObject({
      result: "deliver",
      checks: "unused",
      commit: reviewed,
    });
  });

  it.each([
    ["approved", "deliver"],
    ["changes_requested", "implement"],
  ] as const)(
    "does not blame a change for what main fails itself: %s",
    (verdict, result) => {
      // Main's own run goes on: the check has ended there and that is enough.
      const main = commitAt("main", [{ how: "FAILURE", runGoesOn: true }]);
      const r = look(verdict, red(head(), main));
      expect(r.code, r.err).toBe(0);
      expect(r.outputs).toMatchObject({
        result,
        checks: "unused",
        reason: `main itself fails what failed on ${head().slice(0, 12)}: test`,
      });
      expect(r.outputs).not.toHaveProperty("failedJobs");
    },
  );

  it("sends a change back when it fails more than main does", () => {
    const both = ["test", "test-windows"];
    const main = commitAt("main", [
      { how: "FAILURE" },
      { name: "test-windows" },
    ]);
    const [, , ...jobs] = red(head());
    const failed = both.map((name): Reported => ({ name, how: "FAILURE" }));
    const r = look("approved", [commitAt(head(), failed), main, ...jobs], {
      rules: requires(both),
    });
    expect(r.outputs).toMatchObject({ result: "implement", checks: "red" });
  });

  it("sends a commit back for its checks once, and the next commit again", () => {
    const same = red(head());
    expect(look("approved", same, { visit: 1 }).outputs).toMatchObject({
      result: "implement",
    });
    const again = look("approved", same, { visit: 2 });
    expect(again.outputs).toMatchObject({
      result: "deliver",
      checks: "red",
      reason: expect.stringContaining("sent back for its checks before"),
    });
    // A second run of the first visit is not a second time.
    expect(look("approved", same, { visit: 1 }).outputs).toMatchObject({
      result: "implement",
    });
    const next = red(commit());
    expect(look("approved", next, { visit: 3 }).outputs).toMatchObject({
      result: "implement",
    });
  });

  it("waits for nothing when the forge runs no checks: a conflict, or no required check", () => {
    const conflict = look("approved", [
      commitAt(head(), []),
      pull({ mergeable: "CONFLICTING" }),
    ]);
    expect(conflict.outputs).toMatchObject({
      result: "deliver",
      checks: "unused",
      reason: expect.stringContaining("conflicts with main"),
    });
    const none = look("approved", [], { rules: requires([]) });
    expect(none.outputs).toMatchObject({
      result: "deliver",
      checks: "unused",
      reason: "the rules of main require no check",
    });
  });

  it("asks a forge that does not answer again, within the limit", () => {
    const down = [{ match: ["api"], stderr: "gh: HTTP 502\n", exitCode: 1 }];
    const r = look("approved", down);
    expect(r.code, r.err).toBe(75);
    expect(r.outputs).toEqual({
      waiting: expect.stringContaining("the forge did not answer"),
    });
    expect(look("approved", down, { env: LATE }).outputs).toMatchObject({
      result: "deliver",
      checks: "unused",
    });
  });

  it("ends with a sentence when a setting is missing", () => {
    const r = look("approved", [], { env: { REVIEW_VERDICT: "" } });
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/REVIEW_VERDICT is not set/);
    expect(r.calls).toEqual([]);
  });
});
