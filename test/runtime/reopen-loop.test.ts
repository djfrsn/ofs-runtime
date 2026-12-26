// @module-tag data
/**
 * A task of `examples/review-loop-factory` opened again after its merge (`ofs reopen`,
 * docs/execution.md, "Rounds"). It begins at the fix, whose evidence is what an approved plan names:
 * the plan leads to the fix, so it stands, though the stages of the loop all run again.
 */
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { git, otherClone } from "../helpers/delivery.js";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { putOn } from "../helpers/repo-again.js";
import {
  APPROVED,
  logOf,
  reviewLoopRules,
  reviewState,
  setupLoop,
} from "../helpers/review-loop.js";
import { cli, gateIdFrom, saysOf, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();
const NEW_PR = "https://github.com/example/demo-app/pull/8";

/** The second fix: what the first one left out, and the case of it in the test the plan names. */
const SECOND_FIX = {
  "greet.mjs":
    "export const greet = (name) => `Hello, ${name.trim() === '' ? 'there' : name}!`;\n",
  "greet.test.mjs": `import { strict as assert } from "node:assert";
import { test } from "node:test";
import { greet } from "./greet.mjs";

test("a blank name gets a greeting of its own", () => {
  assert.equal(greet("  "), "Hello, there!");
});
`,
};

const secondFix: FakeRule = {
  kind: "stage",
  stage: "fix",
  visit: 2,
  reply: reply.done(
    { summary: "a blank name is greeted" },
    { files: SECOND_FIX },
  ),
};

describe("a merged task of the review loop is opened again", () => {
  it("begins at the fix with the approved plan, proves it and opens a new pull request", async () => {
    const s = await setupLoop(temp, {
      rules: [secondFix, ...reviewLoopRules()],
    });
    const ofs = (...args: string[]) => cli(args, s.opts);
    const run = await ofs("run", "Add a greeting.");
    const id = taskIdFrom(run.out);
    const answered = await ofs("answer", gateIdFrom(run.out), "approve");
    expect(answered.out, answered.err).toMatch(saysOf(id, "completed"));

    // The pull request is merged, on the newest commit of a target that moved.
    const work = otherClone(
      temp("other"),
      s.remote,
      { "README.md": "# demo app\n" },
      { "theirs.txt": "theirs\n" },
    );
    git(work, "fetch", "-q", "origin", `ofs/${id}`);
    git(work, "merge", "-q", "--no-edit", "FETCH_HEAD");
    const newest = putOn(s.remote, work);
    s.gh.script([
      {
        match: ["pr", "view"],
        stdout: JSON.stringify({
          state: "MERGED",
          mergeCommit: { oid: newest },
          mergedBy: { login: "sam" },
        }),
      },
      NO_OPEN_PR,
      createsPr(NEW_PR),
      reviewState(APPROVED),
    ]);
    const before = logOf(s.home, s.factory, id).length;

    // No stage is named: the fix is of the worker who made the change last.
    const again = await ofs("reopen", id, "--reason", "Blank names too.");
    expect(again.out, again.err).toContain("round 2 begins at fix");
    expect(again.out, again.err).toMatch(saysOf(id, "completed"));

    const events = logOf(s.home, s.factory, id);
    const round = events.slice(before);
    expect(
      round.flatMap((e) => (e.type === "visit.counted" ? [e.stage] : [])),
    ).toEqual(["fix", "deliver", "wait_for_review"]);
    const branch = `ofs/${id}-r2`;
    expect(
      round.find((e) => e.type === "deliver.pull_request")?.payload,
    ).toMatchObject({ url: NEW_PR, head: branch });
    expect(git(s.remote, "diff", "--name-only", newest, branch)).toBe(
      "greet.mjs\ngreet.test.mjs",
    );
    const verified = await ofs("verify", id);
    expect(verified.out, verified.err).toContain("consistent");
    expect(rebuildTaskState(events).status).toBe("completed");
  });
});
