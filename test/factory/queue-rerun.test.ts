/**
 * `factory/land/queue.mjs` when the checks of the pull request's newest commit failed: the forge
 * runs the failed jobs again once for a commit, and whether it did is read from the forge (a run
 * whose attempt is above one). The fake `gh` of `queue.test.ts` plays the forge.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GhReply } from "../helpers/fake-gh.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import {
  added,
  adds,
  callsOf,
  checks,
  jobs,
  PR_URL,
  pull,
  QUEUE_SCRIPT,
  removed,
  reruns,
  runs,
} from "./queue-forge.js";

const START = "2026-12-21T12:00:00.400Z";
const IN_VISIT = "2026-12-21T12:00:03Z";
const LATER = "2026-12-21T12:10:00Z";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-queue-rerun-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** One run of the script for each list of replies, in order: one forge, one log of its calls. */
function looks(steps: readonly GhReply[][], env: NodeJS.ProcessEnv = {}) {
  const gh = shellGh(dir, []);
  const file = join(dir, "outputs.json");
  const seen = steps.map((replies) => {
    gh.script(replies);
    writeFileSync(file, "");
    const result = spawnSync(process.execPath, [QUEUE_SCRIPT], {
      encoding: "utf8",
      env: {
        ...process.env,
        ...gh.env,
        PULL_REQUEST: PR_URL,
        OFS_VISIT_STARTED_AT: START,
        OFS_OUTPUTS_FILE: file,
        ...env,
      },
    });
    const text = readFileSync(file, "utf8");
    const outputs: unknown = text === "" ? undefined : JSON.parse(text);
    return { code: result.status, err: result.stderr, outputs };
  });
  return { seen, calls: callsOf(gh) };
}

const look = (replies: GhReply[], env?: NodeJS.ProcessEnv) => {
  const { seen, calls } = looks([replies], env);
  return { ...seen[0], calls };
};

const FAILED = pull({
  checks: "FAILURE",
  failing: ["windows-tests (1)", "test-windows"],
});
const NAMES = "windows-tests (1), test-windows";
/** The pull request with the check `test` failed on the commit `head`. */
const failedAt = (head: string) =>
  pull({ checks: "FAILURE", failing: ["test"], head });
const ONCE = `landing: checks failed once on ${NAMES}; running them again`;

describe("factory/land/queue.mjs, when the checks of the pull request failed", () => {
  it("has the forge run the failed jobs again the first time, says so and waits", () => {
    const r = look([
      FAILED,
      runs([
        { id: 5, conclusion: "failure" },
        { id: 6, conclusion: "success" },
        { id: 7, conclusion: "cancelled" },
      ]),
      reruns(5),
      reruns(7),
      adds(),
    ]);
    expect(r.err).toBe("");
    expect(r.code).toBe(75);
    expect(r.calls).toEqual(["read", "runs", "rerun 5", "rerun 7"]);
    expect(r.outputs).toEqual({ waiting: ONCE });
  });

  it("ends with failed the second time, and the reason names both failures", () => {
    const r = look([
      FAILED,
      runs([{ id: 5, attempt: 2, conclusion: "failure" }]),
      jobs(5, 1, ["linux-tests (quality)", "test"]),
      reruns(5),
    ]);
    expect(r.code).toBe(0);
    expect(r.calls).toEqual(["read", "runs", "jobs"]);
    expect(r.outputs).toEqual({
      result: "failed",
      reason: `checks failed twice on ${PR_URL}: ${NAMES}; the first time, before they were run again: linux-tests (quality), test`,
    });
  });

  it("ends with failed at once, and asks the forge nothing more, with LAND_RERUN=never", () => {
    const r = look(
      [FAILED, runs([{ id: 5, conclusion: "failure" }]), reruns(5)],
      { LAND_RERUN: "never" },
    );
    expect(r.code).toBe(0);
    expect(r.calls).toEqual(["read"]);
    expect(r.outputs).toEqual({
      result: "failed",
      reason: `checks failed on ${PR_URL}: ${NAMES}`,
    });
    const wrong = look([FAILED], { LAND_RERUN: "twice" });
    expect(wrong.code).toBe(1);
    expect(wrong.err).toMatch(/LAND_RERUN is twice; it is once or never/);
  });

  it("starts again for a new commit: its runs have not been run again", () => {
    const old = "c".repeat(40);
    const next = "d".repeat(40);
    const forge = [
      runs([{ id: 5, attempt: 2, conclusion: "failure" }], old),
      jobs(5, 1, ["test"]),
      runs([{ id: 9, conclusion: "failure" }], next),
      reruns(9),
    ];
    const { seen, calls } = looks([
      [failedAt(old), ...forge],
      [failedAt(next), ...forge],
    ]);
    expect(seen.map((one) => one.code)).toEqual([0, 75]);
    expect(seen[1]?.outputs).toEqual({
      waiting: "landing: checks failed once on test; running them again",
    });
    expect(calls).toEqual(["read", "runs", "jobs", "read", "runs", "rerun 9"]);
  });
});

describe("factory/land/queue.mjs, when the forge is not ready to run the checks again", () => {
  it("waits while a run of the commit has not ended: before the first failure can be run again, and while it is", () => {
    // One job failed and the run goes on: the forge runs nothing again until it has ended.
    const early = look([FAILED, runs([{ id: 5 }]), reruns(5)]);
    expect(early.code).toBe(75);
    expect(early.calls).toEqual(["read", "runs"]);
    expect(early.outputs).toEqual({
      waiting: `landing: checks failed on ${NAMES}; its run has to end before they are run again`,
    });
    // Run again, and the forge still shows the old failure: that is no second failure.
    const under = look([FAILED, runs([{ id: 5, attempt: 2 }]), reruns(5)]);
    expect(under.code).toBe(75);
    expect(under.calls).toEqual(["read", "runs"]);
    expect(under.outputs).toEqual({ waiting: ONCE });
  });

  it("counts a run a person ran again, and one of several, as the one time", () => {
    // Run 5 was run again and passed; run 6 failed only now. The commit had its one time.
    const r = look([
      FAILED,
      runs([
        { id: 5, attempt: 2, conclusion: "success" },
        { id: 6, conclusion: "failure" },
      ]),
      jobs(5, 1, ["test"]),
      reruns(6),
    ]);
    expect(r.code).toBe(0);
    expect(r.calls).toEqual(["read", "runs", "jobs"]);
    expect(r.outputs).toMatchObject({ result: "failed" });
  });

  it("ends with failed and what the forge said when it refuses to run them again, and waits out a limit", () => {
    const list = runs([{ id: 5, conclusion: "failure" }]);
    const refused = look([
      FAILED,
      list,
      { ...reruns(5), stderr: "run 5 cannot be rerun\n", exitCode: 1 },
    ]);
    expect(refused.code).toBe(0);
    expect(refused.outputs).toEqual({
      result: "failed",
      reason: `checks failed on ${PR_URL}: ${NAMES}; the forge did not run them again: run 5 cannot be rerun`,
    });
    const limited = look([
      FAILED,
      { ...list, stderr: "gh: API rate limit exceeded\n", exitCode: 1 },
    ]);
    expect(limited.code).toBe(75);
    expect(limited.outputs).toMatchObject({
      waiting: expect.stringMatching(/limiting requests/),
    });
    const unread = look([
      FAILED,
      { ...list, stderr: "HTTP 403\n", exitCode: 1 },
    ]);
    expect(unread.code).toBe(0);
    expect(unread.outputs).toMatchObject({
      reason: expect.stringMatching(
        /^checks failed on .*: .*; whether they were run again could not be read: HTTP 403$/,
      ),
    });
  });

  it("waits when the forge refuses a rerun shortly after the run ended or the visit started: its list may not show this script's own rerun yet", () => {
    // What `gh run rerun` prints for the forge's 403, with the forge's own words after it.
    const refuses = {
      ...reruns(5),
      stderr: "run 5 cannot be rerun; the forge's own words\n",
      exitCode: 1,
    };
    const waits = {
      waiting: `landing: checks failed once on ${NAMES}; the forge does not run them again yet, asking again (run 5 cannot be rerun; the forge's own words)`,
    };
    const now = new Date().toISOString();
    const old = runs([{ id: 5, conclusion: "failure" }]);
    // The run failed long ago and the visit has just started: the look before this one ran it again.
    const early = look([FAILED, old, refuses], { OFS_VISIT_STARTED_AT: now });
    expect(early.code).toBe(75);
    expect(early.calls).toEqual(["read", "runs", "rerun 5"]);
    expect(early.outputs).toEqual(waits);
    // The visit is old and the run has just ended.
    const fresh = runs([{ id: 5, conclusion: "failure", updatedAt: now }]);
    const late = look([FAILED, fresh, refuses]);
    expect(late.code).toBe(75);
    expect(late.outputs).toEqual(waits);
    // Neither: the forge has had its time, and the refusal is the answer.
    const settled = look([FAILED, old, refuses]);
    expect(settled.code).toBe(0);
    expect(settled.outputs).toMatchObject({
      result: "failed",
      reason: expect.stringMatching(/the forge did not run them again: run 5/),
    });
  });

  it("gives the second failure without the first when the forge does not say what failed then", () => {
    const r = look([
      FAILED,
      runs([{ id: 5, attempt: 3, conclusion: "failure" }]),
    ]);
    expect(r.code).toBe(0);
    expect(r.calls).toEqual(["read", "runs", "jobs"]);
    expect(r.outputs).toEqual({
      result: "failed",
      reason: `checks failed twice on ${PR_URL}: ${NAMES}; the first time, before they were run again: the forge did not say which`,
    });
  });
});

describe("factory/land/queue.mjs, a failed check and a drop from the queue together", () => {
  const dropped = checks([
    { __typename: "CheckRun", name: "test", conclusion: "FAILURE" },
  ]);

  it("runs the checks again once and adds the pull request again once, and no more of either", () => {
    const first = [added(IN_VISIT), removed(LATER, "failed_checks")];
    const second = [...first, added(LATER), removed(LATER, "failed_checks")];
    const passed = { checks: "SUCCESS" as const };
    const again = runs([{ id: 5, attempt: 2, conclusion: "success" }]);
    const { seen, calls } = looks([
      // The checks of the commit fail: run again.
      [FAILED, runs([{ id: 5, conclusion: "failure" }]), reruns(5)],
      // They pass: into the queue.
      [pull(passed), adds()],
      // The queue drops it for its own run's checks: added once more, and nothing is run again.
      [pull({ ...passed, events: first }), dropped, adds(), again, reruns(5)],
      // Dropped again: a person is asked.
      [pull({ ...passed, events: second }), dropped, adds(), again, reruns(5)],
    ]);
    expect(seen.map((one) => one.code)).toEqual([75, 75, 75, 0]);
    expect(seen[3]?.outputs).toMatchObject({
      result: "failed",
      reason: expect.stringMatching(/dropped .* twice in a row/),
    });
    // One rerun and two adds in all; the looks, one after another:
    const one = ["read", "runs", "rerun 5"];
    const two = ["read", "add"];
    const three = ["read", "checks", "add"];
    const four = ["read", "checks"];
    expect(calls).toEqual(one.concat(two, three, four));
  });

  it("does not run the checks again after a drop when they were run again before it", () => {
    // Dropped once, and the commit's own checks read as failed, on their second attempt.
    const r = look([
      pull({
        checks: "FAILURE",
        failing: ["test"],
        events: [added(IN_VISIT), removed(LATER, "failed_checks")],
      }),
      dropped,
      runs([{ id: 5, attempt: 2, conclusion: "failure" }]),
      jobs(5, 1, ["test"]),
      reruns(5),
      adds(),
    ]);
    expect(r.code).toBe(0);
    expect(r.calls).toEqual(["read", "checks", "runs", "jobs"]);
    expect(r.outputs).toMatchObject({
      result: "failed",
      reason: expect.stringMatching(/^checks failed twice on /),
    });
  });
});
