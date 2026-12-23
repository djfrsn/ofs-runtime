/**
 * What the runtime reads from a claim command (docs/execution.md, "Work sources and the claim"):
 * its answer is data, and one that cannot be read is no claim.
 */
import { describe, expect, it } from "vitest";
import type { CommandResult } from "../../src/exec/commands.js";
import {
  claimAnswer,
  claimBranch,
  claimEnv,
  endEnv,
} from "../../src/runtime/work-source.js";

/** A command that ended with `exitCode` and printed `stdout`. */
function ran(stdout: string, over: Partial<CommandResult> = {}): CommandResult {
  return {
    exitCode: 0,
    timedOut: false,
    output: stdout,
    stdout: { text: stdout, overflow: false },
    ...over,
  };
}

describe("the answer of a claim command", () => {
  it("is the item's holder: this runtime, or another with its name on one line", () => {
    expect(claimAnswer(ran('{"claimed": true, "by": "x"}\n'), 1000)).toEqual({
      claimed: true,
    });
    expect(
      claimAnswer(
        ran('{"claimed": false, "by": " sam\\n(sam/r-x) ", "since": "t"}'),
        1000,
      ),
    ).toEqual({ claimed: false, by: "sam (sam/r-x)", since: "t" });
    expect(claimAnswer(ran('{"claimed": false, "by": "sam"}'), 1000)).toEqual({
      claimed: false,
      by: "sam",
    });
  });

  it("is refused when the command failed or printed anything else", () => {
    const refused: Array<[CommandResult, string]> = [
      [ran("", { exitCode: 3 }), "exited with code 3"],
      [ran("", { exitCode: null }), "did not run to its end"],
      [ran("", { exitCode: null, timedOut: true }), "timed out after 2s"],
      [ran("claimed"), "did not print one JSON object"],
      [ran('{"claimed": true}\n{"claimed": true}'), "did not print one JSON"],
      [ran('{"claimed": "yes"}'), "is not an object with `claimed`"],
      [ran('{"claimed": false}'), "does not say `by` whom"],
      [ran('{"claimed": false, "by": " "}'), "does not say `by` whom"],
    ];
    for (const [result, reason] of refused)
      expect(() => claimAnswer(result, 2000)).toThrow(reason);
  });
});

describe("what a claim is asked with", () => {
  it("names the claimant, the item and the branch every runtime derives from its ticket", () => {
    const item = { key: "issue-7", request: "Do it.", ticket: "I-7" };
    expect(claimBranch(item)).toBe("ofs/I-7");
    expect(
      claimEnv({
        claimant: "alex/r-k3m9qa",
        item,
        branch: "ofs/I-7",
        leaseSeconds: 600,
      }),
    ).toEqual({
      OFS_CLAIMANT: "alex/r-k3m9qa",
      OFS_CLAIM_ACTION: "claim",
      OFS_CLAIM_LEASE_SECONDS: "600",
      OFS_ITEM_KEY: "issue-7",
      OFS_ITEM_TICKET: "I-7",
      OFS_ITEM_BRANCH: "ofs/I-7",
    });
  });

  it("refuses an item whose ticket could not be a branch name", () => {
    expect(() => claimBranch({ key: "a", request: "r" })).toThrow(
      "has no `ticket`",
    );
    expect(() =>
      claimBranch({ key: "a", request: "r", ticket: "../x" }),
    ).toThrow("is not a ticket key");
  });
});

describe("a claim that took the item over", () => {
  it("says whom it was held by before, on one line", () => {
    expect(
      claimAnswer(
        ran(
          '{"claimed":true,"after":{"by":"alex\\n(r-a)","expired":"2026-03-04T10:15:00Z"}}',
        ),
        60_000,
      ),
    ).toEqual({
      claimed: true,
      after: { by: "alex (r-a)", expired: "2026-03-04T10:15:00Z" },
    });
    expect(
      claimAnswer(ran('{"claimed":true,"after":{"by":"alex"}}'), 60_000),
    ).toEqual({ claimed: true, after: { by: "alex" } });
  });
});

describe("what a source is told of a task's end", () => {
  it("is the task, how it ended, why, and its pull request", () => {
    const env = endEnv(
      {
        claimant: "alex/r-k3m9qa",
        item: { key: "issue-7", ticket: "I-7" },
        branch: "ofs/I-7",
        leaseSeconds: 600,
      },
      {
        taskId: "t-abc123",
        status: "failed",
        reason: "x".repeat(5000),
        pullRequest: "https://example.test/pull/9",
      },
    );
    expect(env).toMatchObject({
      OFS_CLAIM_ACTION: "end",
      OFS_CLAIMANT: "alex/r-k3m9qa",
      OFS_ITEM_KEY: "issue-7",
      OFS_TASK_ID: "t-abc123",
      OFS_TASK_STATUS: "failed",
      OFS_TASK_PULL_REQUEST: "https://example.test/pull/9",
    });
    expect(env["OFS_TASK_REASON"]).toHaveLength(1000);
  });
});
