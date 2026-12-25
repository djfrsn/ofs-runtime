/**
 * `factory/land/queue.mjs`, run as the program a command stage runs, with a fake `gh` on the PATH:
 * one step a run, decided from the pull request as the forge describes it and from the time the
 * visit started. The whole factory around it is in `queue-factory.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { REASON_LIMIT } from "../../factory/land/queue.mjs";
import type { GhReply } from "../helpers/fake-gh.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import {
  added,
  adds,
  callsOf,
  checks,
  merges,
  PR_URL,
  pull,
  QUEUE_SCRIPT,
  removed,
  runs,
} from "./queue-forge.js";

/** When the visit under test started, and times around it. */
const START = "2026-12-21T12:00:00.400Z";
const EARLIER = "2026-12-21T09:00:00Z";
const IN_VISIT = "2026-12-21T12:00:03Z";
const LATER = "2026-12-21T12:10:00Z";

/** What the script may write to its outputs file, and nothing else. */
const Outputs = z.strictObject({
  result: z
    .enum(["merged", "behind", "failed", "closed", "delivered"])
    .optional(),
  reason: z.string().optional(),
  commit: z.string().optional(),
  landing: z.string().optional(),
  waiting: z.string().optional(),
});

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-queue-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs the script `times` times against the replies; the outputs file starts empty each time. */
function run(
  replies: readonly GhReply[],
  options: { env?: NodeJS.ProcessEnv; found?: boolean; times?: number } = {},
) {
  const gh = shellGh(dir, replies, { found: options.found !== false });
  const file = join(dir, "outputs.json");
  const ran = Array.from({ length: options.times ?? 1 }, () => {
    writeFileSync(file, "");
    const result = spawnSync(process.execPath, [QUEUE_SCRIPT], {
      encoding: "utf8",
      env: {
        ...process.env,
        ...gh.env,
        PULL_REQUEST: PR_URL,
        OFS_VISIT_STARTED_AT: START,
        OFS_OUTPUTS_FILE: file,
        ...options.env,
      },
    });
    return { code: result.status, err: result.stderr };
  });
  const text = readFileSync(file, "utf8");
  return {
    codes: ran.map((r) => r.code),
    err: ran.map((r) => r.err).join(""),
    outputs: text === "" ? undefined : Outputs.parse(JSON.parse(text)),
    calls: callsOf(gh),
  };
}

describe("factory/land/queue.mjs", () => {
  it("adds an open pull request that is not in the queue, once, and asks to be run again", () => {
    const r = run([pull(), adds()]);
    expect(r.err).toBe("");
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read", "add"]);
    expect(r.outputs).toEqual({
      waiting: "landing: in the merge queue, position 3, queued",
    });
  });

  it("says the position and the state of its entry while it is in the queue, from the one read", () => {
    const said = [
      { position: 2, state: "QUEUED" },
      { position: 2, state: "AWAITING_CHECKS" },
      { position: 1, state: "MERGEABLE" },
      { position: 1, state: "UNMERGEABLE" },
      { position: 1, state: "A_NEW_STATE" },
    ].map((queued) => {
      const r = run([pull({ queued })]);
      expect(r.codes).toEqual([75]);
      expect(r.calls).toEqual(["read"]);
      return r.outputs?.waiting;
    });
    expect(said).toEqual([
      "landing: in the merge queue, position 2, queued",
      "landing: in the merge queue, position 2, checks running",
      "landing: in the merge queue, position 1, ready to merge",
      "landing: in the merge queue, position 1, not mergeable",
      "landing: in the merge queue, position 1, a new state",
    ]);
  });

  it("waits for the checks of the pull request before it adds it, and says which wait it is", () => {
    const first = run([pull({ checks: "PENDING" }), adds()]);
    expect(first.codes).toEqual([75]);
    expect(first.calls).toEqual(["read"]);
    expect(first.outputs).toEqual({ waiting: "landing: checks running" });
    const merged = run([pull({ checks: "PENDING", merge: true }), adds()]);
    expect(merged.outputs).toEqual({
      waiting: "landing: took in main, checks running again",
    });
    const unknown = run([pull({ mergeable: "UNKNOWN" }), adds()]);
    expect(unknown.calls).toEqual(["read"]);
    expect(unknown.outputs?.waiting).toMatch(
      /working out whether the branch merges/,
    );
  });

  it("ends with failed and the failed checks when no workflow run of the commit reported them", () => {
    // A check of another service: there is nothing here to run again.
    const r = run([
      pull({ checks: "FAILURE", failing: ["test-windows"] }),
      runs([{ id: 5, conclusion: "success" }]),
      adds(),
    ]);
    expect(r.codes).toEqual([0]);
    expect(r.calls).toEqual(["read", "runs"]);
    expect(r.outputs).toEqual({
      result: "failed",
      reason: `checks failed on ${PR_URL}: test-windows`,
    });
  });

  it("ends with behind when the pull request conflicts with a target this branch does not hold", () => {
    const r = run([
      pull({ mergeable: "CONFLICTING", base: "c".repeat(40) }),
      adds(),
    ]);
    expect(r.codes).toEqual([0]);
    expect(r.calls).toEqual(["read"]);
    expect(r.outputs).toEqual({
      result: "behind",
      reason: `${PR_URL} conflicts with main at ${"c".repeat(40)}`,
    });
  });

  it("ends with behind when the target has moved past what this branch took in", () => {
    // The checkout the test runs in stands for the task's branch: it holds its own HEAD.
    const held = spawnSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).stdout.trim();
    const moved = run([
      pull({ mergeable: "CONFLICTING", base: held, target: "c".repeat(40) }),
      adds(),
    ]);
    expect(moved.codes).toEqual([0]);
    expect(moved.outputs).toEqual({
      result: "behind",
      reason: `${PR_URL} conflicts with main at ${"c".repeat(40)}`,
    });
    // Only a branch that holds the target as it is now waits for the forge to read it again.
    const taken = run([
      pull({ mergeable: "CONFLICTING", base: "c".repeat(40), target: held }),
      adds(),
    ]);
    expect(taken.codes).toEqual([75]);
    expect(taken.outputs).toEqual({
      waiting: "landing: took in main, the forge is reading the branch again",
    });
  });

  it("waits out a forge that does not answer, and only waits when a person merges", () => {
    const down = run([
      { match: ["api"], stderr: "error connecting\n", exitCode: 1 },
    ]);
    expect(down.codes).toEqual([75]);
    expect(down.outputs?.waiting).toMatch(
      /the forge did not answer, asking again/,
    );
    const person = run([pull(), adds()], { env: { LAND_BY: "person" } });
    expect(person.codes).toEqual([75]);
    expect(person.calls).toEqual(["read"]);
    expect(person.outputs).toEqual({
      waiting: `waiting: a person must merge ${PR_URL}`,
    });
  });
});

describe("factory/land/queue.mjs, by what it asks of the forge", () => {
  it("asks again, and fails nothing, when the forge limits requests or answers with a 5xx", () => {
    const limited = {
      match: ["api"],
      stderr: "gh: API rate limit exceeded for user ID 1.\n",
      exitCode: 1,
    };
    const read = run([limited]);
    expect(read.codes).toEqual([75]);
    expect(read.calls).toEqual(["read"]);
    expect(read.outputs).toEqual({
      waiting:
        "landing: the forge is limiting requests (rate limit), asking again later",
    });
    // The read went through and the add was limited: still a wait, with checks passed too.
    const add = run([pull({ checks: "SUCCESS" }), { ...adds(), ...limited }]);
    expect(add.codes).toEqual([75]);
    expect(add.outputs?.waiting).toMatch(/limiting requests/);
    const broken = run([
      pull({ checks: "SUCCESS" }),
      { ...adds(), stderr: "gh: HTTP 502\n", exitCode: 1 },
    ]);
    expect(broken.codes).toEqual([75]);
    expect(broken.outputs?.waiting).toMatch(
      /did not answer, asking again .*HTTP 502/,
    );
  });

  it("makes one call to the forge for a look that only waits", () => {
    for (const is of [
      { checks: "PENDING" as const },
      { queued: { position: 1, state: "QUEUED" } },
      { mergeable: "UNKNOWN" as const },
    ])
      expect(run([pull(is), adds()]).calls).toEqual(["read"]);
  });

  it("merges a ready pull request itself where the target has no queue (LAND_BY=merge)", () => {
    const r = run([pull({ queue: false, checks: "SUCCESS" }), merges()], {
      env: { LAND_BY: "merge" },
    });
    expect(r.err).toBe("");
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read", "merge"]);
    expect(r.outputs).toEqual({ waiting: "landing: merging" });
  });

  it("ends after one step with where the landing stands when completed means delivered", () => {
    const r = run([pull(), adds()], { env: { LAND_COMPLETE: "delivered" } });
    expect(r.codes).toEqual([0]);
    expect(r.calls).toEqual(["read", "add"]);
    expect(r.outputs).toEqual({
      result: "delivered",
      landing: "landing: in the merge queue, position 3, queued",
    });
  });

  it("does not add it again while it is in the queue", () => {
    const r = run(
      [
        { ...pull(), once: true },
        adds(),
        pull({
          queued: { position: 1, state: "QUEUED" },
          events: [added(IN_VISIT)],
        }),
      ],
      { times: 3 },
    );
    expect(r.codes).toEqual([75, 75, 75]);
    expect(r.calls).toEqual(["read", "add", "read", "read"]);
  });

  it("does not add it again when only the event of this visit's add shows yet", () => {
    // A run after a crash right behind the add: the forge shows the event and no entry.
    const r = run([pull({ events: [added(IN_VISIT)] }), adds()]);
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read"]);
  });

  it("knows its own add when this machine's clock is a few seconds ahead of the forge's", () => {
    const r = run([pull({ events: [added("2026-12-21T11:59:52Z")] }), adds()]);
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read"]);
  });

  it("ends with merged once the pull request has merged", () => {
    const r = run([
      pull({
        state: "MERGED",
        commit: "d".repeat(40),
        events: [added(IN_VISIT), removed(LATER, "merged")],
      }),
    ]);
    expect(r.codes).toEqual([0]);
    expect(r.outputs).toEqual({ result: "merged", commit: "d".repeat(40) });
    expect(r.calls).toEqual(["read"]);
  });

  it("asks again when the queue says merged and the pull request still reads as open", () => {
    const r = run([
      pull({ events: [added(IN_VISIT), removed(LATER, "merged")] }),
    ]);
    expect(r.codes).toEqual([75]);
    expect(r.outputs).toEqual({ waiting: "landing: in the merge queue" });
  });
});

describe("factory/land/queue.mjs, after the queue dropped the pull request", () => {
  const FAILED_CHECKS = checks([
    { __typename: "CheckRun", name: "test", conclusion: "FAILURE" },
    { __typename: "CheckRun", name: "lint", conclusion: "SUCCESS" },
    { __typename: "StatusContext", context: "deploy", state: "ERROR" },
  ]);

  it("adds it once more after the queue dropped it, and says so with the failed checks", () => {
    const r = run([
      pull({ events: [added(IN_VISIT), removed(LATER, "a reason")] }),
      FAILED_CHECKS,
      adds(),
    ]);
    expect(r.err).toBe("");
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read", "checks", "add"]);
    expect(r.outputs).toEqual({
      waiting:
        "landing: in the merge queue again, position 3, queued, after it dropped the pull request once (a reason; failed checks: test, deploy)",
    });
  });

  it("ends with failed, the forge's reason and the failed checks after a second drop", () => {
    const r = run([
      pull({
        events: [
          added(IN_VISIT),
          removed(LATER, "a reason"),
          added(LATER),
          removed(LATER, "a reason again"),
        ],
      }),
      FAILED_CHECKS,
      adds(),
    ]);
    expect(r.codes).toEqual([0]);
    expect(r.outputs).toEqual({
      result: "failed",
      reason: `the merge queue dropped ${PR_URL} twice in a row; the last time: a reason again; failed checks: test, deploy`,
    });
    expect(r.calls).toEqual(["read", "checks"]);
  });

  it("gives the reason alone when the checks cannot be read, as one line cut to the limit", () => {
    const events = [
      added(IN_VISIT),
      removed(LATER, "once"),
      added(LATER),
      removed(LATER, `first\nsecond\u001b ${"x".repeat(REASON_LIMIT)}`),
    ];
    const r = run([pull({ events })]); // no reply for the checks: that call fails
    expect(r.codes).toEqual([0]);
    const reason = r.outputs?.reason;
    expect(reason).toMatch(/the last time: first second x+…$/);
    expect(reason).toHaveLength(REASON_LIMIT);
  });

  it("adds it again in a later visit and does not report the earlier rejection", () => {
    const r = run([
      pull({ events: [added(EARLIER), removed(EARLIER, "an old reason")] }),
      adds(),
    ]);
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read", "add"]);
    expect(r.outputs).toEqual({
      waiting: "landing: in the merge queue, position 3, queued",
    });
  });

  it("ends with failed and what the forge said when it refuses the add", () => {
    const refuses = { ...adds(), stderr: "gh: Not ready", exitCode: 1 };
    // No checks reported yet, just after a push: the forge is not ready, so it is asked again.
    const early = run([pull(), refuses]);
    expect(early.codes).toEqual([75]);
    expect(early.outputs?.waiting).toMatch(/did not take .*Not ready/);
    const r = run([pull({ checks: "SUCCESS" }), refuses]);
    expect(r.codes).toEqual([0]);
    expect(r.outputs?.result).toBe("failed");
    expect(r.outputs?.reason).toMatch(
      /the forge did not take .*: gh: Not ready/,
    );
  });

  it.each([
    {
      name: "gh is missing",
      replies: [],
      options: { found: false },
      says: [/gh\) is not on the PATH/, /install it/],
    },
    {
      name: "the task has no pull request",
      replies: [pull()],
      options: { env: { PULL_REQUEST: "" } },
      says: [/no pull request for this task/, /set it to/],
    },
    {
      name: "the target branch has no queue",
      replies: [pull({ queue: false }), adds()],
      says: [/target branch main of .* has no merge queue/, /turn one on/],
    },
    {
      name: "gh is not signed in",
      replies: [
        {
          match: ["api"],
          stderr: "To get started with GitHub CLI, please run: gh auth login\n",
          exitCode: 4,
        },
      ],
      says: [/not signed in for github\.com/, /run gh auth login --hostname/],
    },
    {
      name: "the pull request was closed",
      replies: [pull({ state: "CLOSED" })],
      says: [/closed without being merged/, /reopen it/],
    },
  ])("fails with the cause and the next step when $name", (c) => {
    const r = run(c.replies, c.options);
    expect(r.codes).toEqual([1]);
    for (const text of c.says) expect(r.err).toMatch(text);
    expect(r.err.trim().split("\n")).toHaveLength(1);
    expect(r.outputs).toBeUndefined();
  });
});
