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
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import {
  added,
  adds,
  callsOf,
  checks,
  PR_URL,
  pull,
  QUEUE_SCRIPT,
  removed,
} from "./queue-forge.js";

/** When the visit under test started, and times around it. */
const START = "2026-12-21T12:00:00.400Z";
const EARLIER = "2026-12-21T09:00:00Z";
const IN_VISIT = "2026-12-21T12:00:03Z";
const LATER = "2026-12-21T12:10:00Z";

/** What the script may write to its outputs file, and nothing else. */
const Outputs = z.strictObject({
  result: z.enum(["merged", "rejected"]),
  reason: z.string().optional(),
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
  const gh = fakeGh(dir, replies, { found: options.found !== false });
  const file = join(dir, "outputs.json");
  const runs = Array.from({ length: options.times ?? 1 }, () => {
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
    codes: runs.map((r) => r.code),
    err: runs.map((r) => r.err).join(""),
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
    expect(r.outputs).toBeUndefined();
  });

  it("does not add it again while it is in the queue", () => {
    const r = run(
      [
        { ...pull(), once: true },
        adds(),
        pull({ queued: true, events: [added(IN_VISIT)] }),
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
        events: [added(IN_VISIT), removed(LATER, "merged")],
      }),
    ]);
    expect(r.codes).toEqual([0]);
    expect(r.outputs).toEqual({ result: "merged" });
    expect(r.calls).toEqual(["read"]);
  });

  it("asks again when the queue says merged and the pull request still reads as open", () => {
    const r = run([
      pull({ events: [added(IN_VISIT), removed(LATER, "merged")] }),
    ]);
    expect(r.codes).toEqual([75]);
    expect(r.outputs).toBeUndefined();
  });

  it("ends with rejected, the forge's reason and the failed checks after a removal", () => {
    const r = run([
      pull({ events: [added(IN_VISIT), removed(LATER, "a reason")] }),
      checks([
        { __typename: "CheckRun", name: "test", conclusion: "FAILURE" },
        { __typename: "CheckRun", name: "lint", conclusion: "SUCCESS" },
        { __typename: "StatusContext", context: "deploy", state: "ERROR" },
      ]),
    ]);
    expect(r.err).toBe("");
    expect(r.codes).toEqual([0]);
    expect(r.outputs).toEqual({
      result: "rejected",
      reason: "a reason; failed checks: test, deploy",
    });
    expect(r.calls).toEqual(["read", "checks"]);
  });

  it("gives the reason alone when the checks cannot be read, as one line cut to the limit", () => {
    const events = [
      added(IN_VISIT),
      removed(LATER, `first\nsecond\u001b ${"x".repeat(REASON_LIMIT)}`),
    ];
    const r = run([pull({ events })]); // no reply for the checks: that call fails
    expect(r.codes).toEqual([0]);
    const reason = r.outputs?.reason;
    expect(reason).toMatch(/^first second x+…$/);
    expect(reason).toHaveLength(REASON_LIMIT);
  });

  it("adds it again in a later visit and does not report the earlier rejection", () => {
    const r = run([
      pull({ events: [added(EARLIER), removed(EARLIER, "an old reason")] }),
      adds(),
    ]);
    expect(r.codes).toEqual([75]);
    expect(r.calls).toEqual(["read", "add"]);
    expect(r.outputs).toBeUndefined();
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
    {
      name: "the forge refuses the add",
      replies: [pull(), { ...adds(), stderr: "gh: Not ready", exitCode: 1 }],
      says: [/Not ready/, /make it ready to merge/],
    },
  ])("fails with the cause and the next step when $name", (c) => {
    const r = run(c.replies, c.options);
    expect(r.codes).toEqual([1]);
    for (const text of c.says) expect(r.err).toMatch(text);
    expect(r.err.trim().split("\n")).toHaveLength(1);
    expect(r.outputs).toBeUndefined();
  });
});
