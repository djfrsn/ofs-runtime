/**
 * `factory/land/early.mjs`, run as the program the stage `early_result` runs, in a repository of
 * its own and with a fake `gh`: what the checks of the reviewed commit said, and where the task
 * goes. The factory around it is in `test/runtime/own-factory-early.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { git } from "../helpers/delivery.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { refOf } from "../helpers/repo-again.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import {
  type Ended,
  FAILED_JOB,
  FAILED_LINE,
  greenAgain,
  halfRerun,
  logs,
  RERUN,
  red,
  redTwice,
  refuses,
  runningAgain,
} from "./early-forge.js";
import { commitAt, RERUNS, type Reported, requires } from "./mend-forge.js";
import { PR_URL, pull } from "./queue-forge.js";

const SCRIPT = fileURLToPath(
  new URL("../../factory/land/early.mjs", import.meta.url),
);

let dir = "";
let tree = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-early-"));
  tree = join(dir, "task");
  copyGitFixture(tree, "a task's branch with one empty commit", (made) => {
    git(made, "init", "-q", "-b", "task");
    commit(made);
  });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A new commit in the task's worktree. */
function commit(at = tree): string {
  git(at, "commit", "-q", "--allow-empty", "-m", "the change");
  return refOf(at);
}
const head = () => refOf(tree);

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
  const gh = shellGh(dir, [...replies, options.rules ?? requires()]);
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
  const calls = gh.calls();
  /** The calls that ask for a rerun. */
  const reruns = calls.flatMap(({ args }) =>
    args[1] === "rerun" ? [args] : [],
  );
  return { code: ran.status, err: ran.stderr, outputs, calls, reruns };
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
      // After an approval the first red is not the last word: the failed job ran again.
      const forge = verdict === "approved" ? redTwice(head()) : red(head());
      const r = look(verdict, forge);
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
    const r = look("approved", [logs(500), ...redTwice(head())]);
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
    const r = look("approved", redTwice(head()), { env: LATE });
    expect(r.outputs).toMatchObject({ result: "implement", checks: "red" });
  });
});

const CUT = `${FAILED_JOB}: cut off by the forge after 18 min (cancelled)`;
const RUNS_AGAIN = {
  waiting: `early checks: a failed job runs again: ${FAILED_JOB}, cancelled`,
};

describe("factory/land/early.mjs, when an approved commit is red", () => {
  /** What the forge says when the job was cut off, before anything ran again. */
  const cutOff = () => red(head(), undefined, "cancelled");

  it("has the forge run the failed jobs again once, also when it is started again", () => {
    const asked = look("approved", [...cutOff(), RERUNS]);
    expect(asked.code, asked.err).toBe(75);
    expect(asked.outputs).toEqual(RUNS_AGAIN);
    expect(asked.reruns).toEqual([RERUN]);
    // Each look is a process of its own, and what the forge says is all it goes by.
    const again = [...runningAgain(head()), RERUNS];
    for (const next of [look("approved", again), look("approved", again)]) {
      expect(next.code, next.err).toBe(75);
      expect(next.outputs).toEqual(RUNS_AGAIN);
      expect(next.reruns).toEqual([]);
    }
  });

  it("goes on to deliver when the second result is green, and says what ran again", () => {
    const r = look("approved", [...greenAgain(head()), RERUNS]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({
      result: "deliver",
      checks: "green",
      rerun: [CUT],
    });
    expect(r.reruns).toEqual([]);
  });

  it("goes back with both results when the second is red, and asks for no third", () => {
    const r = look("approved", [...redTwice(head(), "cancelled"), RERUNS]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({
      result: "implement",
      checks: "red",
      reason: `required checks failed on ${head().slice(0, 12)}: test; before their rerun: ${CUT}; after it: ${FAILED_JOB}: failed`,
      failedJobs: [FAILED_JOB, "test"],
      logs: [{ job: FAILED_JOB, tail: ["line 0", FAILED_LINE] }],
      rerun: [CUT],
    });
    expect(r.reruns).toEqual([]);
  });

  // A stop between the requests for two workflows leaves the second one out: one rerun a commit.
  it("says which failed job was left out of the commit's one rerun", () => {
    const r = look("approved", [...halfRerun(head()), RERUNS], {
      rules: requires(["test", "docs"]),
    });
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({
      result: "implement",
      reason: `required checks failed on ${head().slice(0, 12)}: docs; before their rerun: ${CUT}; after it: docs: failed; not run again: docs: failed`,
      failedJobs: ["docs"],
      rerun: [CUT],
    });
    expect(r.reruns).toEqual([]);
  });

  it("goes back with the forge's refusal of the rerun", () => {
    const why = "Must have admin rights to Repository.";
    const r = look("approved", [...cutOff(), refuses(why)]);
    expect(r.code, r.err).toBe(0);
    expect(r.outputs).toMatchObject({
      result: "implement",
      checks: "red",
      reason: expect.stringContaining(
        `; not run again: run 41 cannot be rerun; ${why}`,
      ),
    });
    expect(r.outputs).not.toHaveProperty("rerun");
  });

  // Just after the request the forge's list of runs can still show the first attempt as ended.
  it("waits when the forge refuses because the jobs run already", () => {
    const running = refuses("This workflow is already running");
    const r = look("approved", [...cutOff(), running]);
    expect(r.code, r.err).toBe(75);
    expect(r.outputs).toEqual(RUNS_AGAIN);
  });

  it("asks again later when the forge does not answer the request", () => {
    const down = { match: RERUN, stderr: "gh: HTTP 502\n", exitCode: 1 };
    const r = look("approved", [...cutOff(), down]);
    expect(r.code, r.err).toBe(75);
    expect(r.outputs).toEqual({
      waiting: expect.stringContaining("the forge did not answer"),
    });
  });

  it("waits for the rerun until twice the limit, and asks for none after that", () => {
    const running = runningAgain(head());
    expect(look("approved", running, { env: LATE }).code).toBe(75);
    const env = { OFS_VISIT_STARTED_AT: ago(3601) };
    expect(look("approved", running, { env }).outputs).toMatchObject({
      result: "deliver",
      checks: "unused",
      reason: expect.stringContaining("not waited for after 3600 seconds"),
      rerun: [CUT],
    });
    const late = look("approved", [...cutOff(), RERUNS], { env });
    expect(late.reruns).toEqual([]);
    expect(late.outputs).toMatchObject({
      result: "implement",
      reason: expect.stringContaining("not run again: more than 3600 seconds"),
    });
  });
});

describe("factory/land/early.mjs, when the review asked for changes", () => {
  it.each<[Ended, string]>([
    ["cancelled", "cancelled"],
    ["timed_out", "timed out"],
  ])(
    "goes back at once without a rerun, and names a job that ended %s as cut off",
    (how, words) => {
      const cut = `${FAILED_JOB}: cut off by the forge after 18 min (${words})`;
      const forge = red(head(), undefined, how);
      const r = look("changes_requested", [...forge, RERUNS]);
      expect(r.code, r.err).toBe(0);
      expect(r.outputs).toMatchObject({
        result: "implement",
        checks: "red",
        reason: expect.stringContaining(cut),
        failedJobs: [cut, "test"],
      });
      expect(r.outputs).not.toHaveProperty("rerun");
      expect(r.reruns).toEqual([]);
    },
  );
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

  it("reads the pull request's runs of the reviewed commit, and of main only those of a push", () => {
    const event = "pull_request";
    const passed = commitAt(head(), [{ event }]);
    expect(look("approved", [passed]).outputs).toMatchObject({
      checks: "green",
    });
    // The run of a landed pull request, cancelled, is no failure of main.
    const main = commitAt("main", [{}, { how: "CANCELLED", event, run: 42 }]);
    expect(look("approved", red(head(), main)).outputs).toMatchObject({
      result: "implement",
      checks: "red",
    });
  });

  it("sends a change back when it fails more than main does", () => {
    const both = ["test", "test-windows"];
    const main = commitAt("main", [
      { how: "FAILURE" },
      { name: "test-windows" },
    ]);
    const failed = both.map((name): Reported => ({ name, how: "FAILURE" }));
    const forge = [commitAt(head(), failed), main, ...redTwice(head())];
    const r = look("approved", forge, { rules: requires(both) });
    expect(r.outputs).toMatchObject({ result: "implement", checks: "red" });
  });

  it("sends a commit back for its checks once, and the next commit again", () => {
    const same = redTwice(head());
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
    const next = redTwice(commit());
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
