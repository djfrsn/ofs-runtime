// @module-tag protection
/**
 * How a direct landing makes the forge show its pull request as merged (`factory/land/direct.mjs`,
 * docs/delivery.md, "Landing on the factory's own check"): the pull request's branch is at the
 * commit that lands before the base moves, and back where it was when the commit does not land.
 * The origin's `update` hook writes down every move of a branch, in the order they came.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { remotePush } from "../../src/deliver/pushed.js";
import { toolRunner } from "../../src/deliver/target.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { envelope } from "../deliver/sync-setup.js";
import { BESIDE } from "../helpers/beside.js";
import { it as batchIt } from "./direct-batch-setup.js";
import {
  branchOf,
  noted,
  type Pull,
  pullOf,
  pullUrl,
  pushedMeanwhile,
  reads,
  REFUSE_MAIN,
  shortPauses,
  stands,
  two,
  watchUpdates,
  WRITES,
} from "./direct-merged-setup.js";
import { CHECK, git, it, type Landing, until } from "./direct-repos.js";

const CLOSED_WORDS = "so the forge shows this pull request as closed";

describe("a pull request whose change lands directly", BESIDE, () => {
  it("has its branch at the commit before the base moves, with a lease, and is not closed when the forge says merged", async ({
    at,
  }) => {
    const before = at.tip();
    // The forge takes a moment: the first look finds it open.
    const { head, gh, land, asked } = pullOf(at, [
      { ...stands("OPEN"), once: true },
      stands("MERGED"),
    ]);
    const updates = watchUpdates(at.origin);
    const trace = join(at.dir, "git-trace");

    const ran = await land({ GIT_TRACE: trace });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    const landed = at.tip();
    expect(ran.outputs?.commit).toBe(landed);
    expect(updates()).toEqual([
      ["task-a", head, landed],
      ["main", before, landed],
    ]);
    expect(readFileSync(trace, "utf8")).toContain(
      `--force-with-lease=refs/heads/task-a:${head}`,
    );
    expect(asked()).toEqual(["view", "view", "view", "comment"]);
    const [url, flag, words] = gh.calls().at(-1)?.args.slice(2) ?? [];
    expect([url, flag]).toEqual([pullUrl(7), "--body"]);
    expect(words).toContain(`Landed on main as ${landed}, a squash`);
    expect(words).not.toContain(CLOSED_WORDS);
    expect(ran.outputs?.note).toBeUndefined();
    expect(noted(at)).toEqual([]);
    expect(at.leftovers()).toEqual([]);
  });

  it("is closed with the comment when the forge still says open after a few looks", async ({
    at,
  }) => {
    const { gh, land, asked } = pullOf(at, [stands("OPEN")]);
    const { env, pauses } = shortPauses(at.dir, gh);
    const ran = await land(env);
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.note).toBeUndefined();
    expect(pauses()).toEqual([1000, 2000, 4000]);
    expect(asked().slice(-2)).toEqual(["view", "close"]);
    expect(asked()).not.toContain("comment");
    const words = gh.calls().at(-1)?.args[4];
    expect(words).toContain(`Landed on main as ${at.tip()}`);
    expect(words).toContain(CLOSED_WORDS);
  });

  it("lands and is closed as before when the remote does not let its branch be moved", async ({
    at,
  }) => {
    const { head, land, asked } = pullOf(at, []);
    watchUpdates(at.origin, 'if [ "$1" = refs/heads/task-a ]; then exit 1; fi');
    const ran = await land();
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.note).toContain(
      "did not let the landing move the pull request's branch (task-a)",
    );
    expect(branchOf(at, "task-a")).toBe(head);
    expect(asked()).toEqual(["view", "view", "close"]);
    expect(noted(at)).toEqual([]);
  });

  it("is only commented on when it is merged by the time it would be closed", async ({
    at,
  }) => {
    // `gh` refuses to close it, since the forge shows it as merged only now.
    const { gh, land, asked } = pullOf(at, [
      { ...stands("OPEN"), once: true },
      stands("MERGED"),
      { match: ["pr", "close"], exitCode: 1 },
    ]);
    watchUpdates(at.origin, 'if [ "$1" = refs/heads/task-a ]; then exit 1; fi');
    const ran = await land();
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.note).not.toContain("left open");
    expect(asked().slice(-3)).toEqual(["close", "view", "comment"]);
    expect(gh.calls().at(-1)?.args[4]).not.toContain(CLOSED_WORDS);
  });

  it("is not closed when the look before the close finds it merged, though its branch was not moved", async ({
    at,
  }) => {
    const { gh, land, asked } = pullOf(at, [stands("MERGED")]);
    watchUpdates(at.origin, 'if [ "$1" = refs/heads/task-a ]; then exit 1; fi');
    const ran = await land();
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(asked()).toEqual(["view", "view", "comment"]);
    expect(gh.calls().at(-1)?.args[4]).not.toContain(CLOSED_WORDS);
  });

  it("keeps what somebody pushed to its branch during the check, and lands nothing", async ({
    at,
  }) => {
    const before = at.tip();
    const { head, land, asked } = pullOf(at, []);
    const { theirs, env } = pushedMeanwhile(at, "task-a");
    const trace = join(at.dir, "git-trace");

    const ran = await land({ ...env, GIT_TRACE: trace });

    // The move was tried, on the commit read before the check, and refused.
    expect(readFileSync(trace, "utf8")).toContain(
      `--force-with-lease=refs/heads/task-a:${head}`,
    );
    expect(ran.outputs?.result, ran.err).toBe("behind");
    expect(ran.outputs?.reason).toContain(`task-a is at ${theirs}`);
    expect(branchOf(at, "task-a")).toBe(theirs);
    expect(at.tip()).toBe(before);
    expect(asked()).not.toContain("close");
    expect(noted(at)).toEqual([]);
    expect(git(at.work, "for-each-ref", "refs/ofs")).toBe("");

    // One that was there before the landing began stops it before a check runs.
    const again = await land({ LAND_CHECK: "node --version" });
    expect(again.outputs?.result, again.err).toBe("behind");
    expect(again.outputs?.ran).toBeUndefined();
    expect(branchOf(at, "task-a")).toBe(theirs);
  });
});

describe("a branch whose commit does not land", BESIDE, () => {
  it("is back at the commit it held when the push to the base is refused", async ({
    at,
  }) => {
    const before = at.tip();
    const { head, land, asked } = pullOf(at, []);
    const updates = watchUpdates(at.origin, REFUSE_MAIN);

    const ran = await land();

    expect(ran.outputs?.result, ran.err).toBe("failed");
    const commit = updates()[0]?.[2] ?? "";
    expect(updates()).toEqual([
      ["task-a", head, commit],
      ["main", before, commit],
      ["task-a", commit, head],
    ]);
    expect(branchOf(at, "task-a")).toBe(head);
    expect(asked()).toEqual(["view"]);
    expect(noted(at)).toEqual([]);
  });

  it("is back before the next round when the base moved, and then goes with the new commit", async ({
    at,
  }) => {
    const other = at.task("other", { "other.txt": "o\n" });
    const { head, land } = pullOf(at, [stands("MERGED")]);
    const updates = watchUpdates(at.origin);
    const file = at.checkFile(
      "moves.cjs",
      `require("node:child_process").execFileSync("git", ["push", "-q", "origin", "other:main"], { cwd: ${JSON.stringify(other)}, stdio: "ignore" });`,
    );

    // The check runs again in the second round, where its push finds the base at `other` already.
    const ran = await land({ LAND_CHECK: CHECK, CHECK_FILE: file });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.moved).toBe("1");
    const moves = updates().filter(([name]) => name === "task-a");
    const first = moves[0]?.[2] ?? "";
    expect(first).not.toBe(at.tip());
    expect(moves).toEqual([
      ["task-a", head, first],
      ["task-a", first, head],
      ["task-a", head, at.tip()],
    ]);
  });

  it("makes the landing wait while the remote does not take it back, and is back at the next look", async ({
    at,
  }) => {
    const { head, land } = pullOf(at, []);
    const refuses = `${REFUSE_MAIN}\nif [ "$3" = ${head} ]; then exit 1; fi`;
    watchUpdates(at.origin, refuses);

    for (let look = 0; look < 2; look += 1) {
      const ran = await land();
      expect(ran.code, ran.err).toBe(75);
      expect(ran.outputs?.waiting).toContain("did not take the pull request's");
      expect(branchOf(at, "task-a")).not.toBe(head);
      expect(noted(at)).toHaveLength(1);
    }

    watchUpdates(at.origin, REFUSE_MAIN);
    expect((await land()).outputs?.result).toBe("failed");
    expect(branchOf(at, "task-a")).toBe(head);
    expect(noted(at)).toEqual([]);
  });
});

/**
 * Runs the landing until the origin has the push of the base; then it dies, and the origin takes the
 * push (`code` 0) or not.
 */
async function killed(at: Landing, land: Pull["land"], code: number) {
  const pid = join(at.dir, "pid");
  watchUpdates(
    at.origin,
    `if [ "$1" = refs/heads/main ]; then kill -9 "$(cat '${pid}')"; exit ${code}; fi`,
  );
  const ran = await land({}, (id) => {
    writeFileSync(pid, String(id));
  });
  expect(ran.outputs).toBeUndefined();
  watchUpdates(at.origin);
}

// The remote's hook ends the landing between its two pushes. Git's `sh` on Windows does not know the
// ids of the system's processes.
describe.skipIf(process.platform === "win32")(
  "a landing that is killed at the push to the base",
  BESIDE,
  () => {
    it("leaves the branch to the next landing, whichever task's it is, which puts it back", async ({
      at,
    }) => {
      const { head, land, gh } = pullOf(at, [stands("MERGED")]);
      await killed(at, land, 1);
      expect(branchOf(at, "task-a")).not.toBe(head);

      const b = at.task("task-b", { "b.txt": "b\n" });
      expect((await at.run(b, gh.env)).outputs?.result).toBe("merged");
      expect(branchOf(at, "task-a")).toBe(head);
      expect(noted(at)).toEqual([]);

      // Its own next run does not take the branch for one that somebody else changed.
      const again = await land({ LAND_CHECK: "node --version" });
      expect(again.outputs?.result, again.err).toBe("merged");
      expect(branchOf(at, "task-a")).toBe(at.tip());
    });

    it("ends as merged with its own commit at the next run, with one comment however often it runs", async ({
      at,
    }) => {
      const { land, gh, asked } = pullOf(at, []);
      await killed(at, land, 0);
      await until(
        () => branchOf(at, "task-a") === at.tip(),
        "the push reached the base",
      );
      const landed = at.tip();

      gh.script([stands("MERGED"), reads("task-a", 7, "MERGED"), ...WRITES]);
      const again = await land();
      // The forge says merged before the landing could: what was checked is not lost.
      expect(again.outputs, again.err).toEqual({
        result: "merged",
        commit: landed,
        checked: expect.stringContaining("the delivery's check"),
        ran: "",
        moved: "0",
      });
      expect(asked().at(-1)).toBe("comment");
      const words = gh.calls().at(-1)?.args[4] ?? "";
      expect(words).toContain(`Landed on main as ${landed}`);
      expect(words).not.toContain("was stopped before it said");

      gh.script([
        stands("MERGED", [words]),
        reads("task-a", 7, "MERGED"),
        ...WRITES,
      ]);
      expect((await land()).outputs?.commit).toBe(landed);
      expect(asked().filter((what) => what === "comment")).toHaveLength(1);
      expect(noted(at)).toEqual([]);
    });
  },
);

describe(
  "the pull requests of several changes that land together",
  BESIDE,
  () => {
    batchIt(
      "are each at their own commit of the stack before the one push",
      async ({ t }) => {
        const { at, checking, look, waitInLine } = t;
        const before = at.tip();
        const { heads, gh, mine } = two(at, [
          stands("MERGED", [], 1),
          stands("MERGED", [], 2),
        ]);
        const { env, runs } = checking();
        await waitInLine(["t-b"], { ...env, ...mine(2) });
        const updates = watchUpdates(at.origin);

        const a = await look("t-a", { ...env, ...mine(1) });

        expect(a.outputs?.result, a.err).toBe("merged");
        expect(runs()).toHaveLength(1);
        const [first, second] = [
          git(at.origin, "rev-parse", "main~1"),
          at.tip(),
        ];
        expect(updates().slice(0, 2).toSorted()).toEqual([
          ["t-a", heads[0], first],
          ["t-b", heads[1], second],
        ]);
        expect(updates().slice(2)).toEqual([["main", before, second]]);

        // The forge calls the second one merged before its own task has looked.
        gh.script([
          stands("MERGED", [], 2),
          reads("t-b", 2, "MERGED"),
          ...WRITES,
        ]);
        const b = await look("t-b", { ...env, ...mine(2) });
        expect(b.outputs?.commit, b.err).toBe(second);
        // So the runtime does not record a merge by somebody else.
        expect(b.outputs?.checked).toContain("2 changes that landed together");
        const told = gh
          .calls()
          .filter(({ args }) => args[0] === "pr" && args[1] !== "view");
        expect(told.map((call) => call.args.slice(1, 3))).toEqual([
          ["comment", pullUrl(1)],
          ["comment", pullUrl(2)],
        ]);
      },
    );

    batchIt(
      "do not land with one that somebody pushed to meanwhile, whose push stays",
      async ({ t }) => {
        const { at, look, waitInLine } = t;
        const { mine } = two(at, [stands("MERGED", [], 1)]);
        const { theirs, env: pushes } = pushedMeanwhile(at, "t-b");
        const env = { ...pushes, LAND_BATCH: "4" };
        await waitInLine(["t-b"], { ...env, ...mine(2) });

        const a = await look("t-a", { ...env, ...mine(1) });

        expect(a.outputs?.result, a.err).toBe("merged");
        expect(at.subjects()).toEqual(["Change t-a (#1)", "initial"]);
        expect(branchOf(at, "t-a")).toBe(at.tip());
        expect(branchOf(at, "t-b")).toBe(theirs);
        const b = await look("t-b", { ...env, ...mine(2) });
        expect(b.outputs?.result, b.err).toBe("behind");
        expect(branchOf(at, "t-b")).toBe(theirs);
      },
    );
  },
);

/** The pushes of somebody else that a delivery's look at the branch finds. */
async function noticed(at: Landing, tree: string, head: string) {
  const events: OfsEvent[] = [
    {
      ...envelope("t-a", 5),
      type: "deliver.pushed",
      payload: {
        visit: 1,
        attempt: 1,
        repository: "example/demo-app",
        remote: "origin",
        branch: "task-a",
        commit: head,
      },
    },
  ];
  git(tree, "fetch", "-q", "origin", "main", "task-a");
  const run = toolRunner(process.env);
  return remotePush((args) => run("git", ["-C", tree, ...args], tree), {
    dir: tree,
    tip: branchOf(at, "task-a"),
    target: at.tip(),
    events,
  });
}

describe("what the runtime notices of the landing's own move", BESIDE, () => {
  it("is nothing after it landed, and nothing after it was put back", async ({
    at,
  }) => {
    const { tree, head, land } = pullOf(at, [stands("MERGED")]);
    watchUpdates(at.origin, REFUSE_MAIN);
    expect((await land()).outputs?.result).toBe("failed");
    expect(await noticed(at, tree, head)).toEqual([]);

    watchUpdates(at.origin);
    expect((await land()).outputs?.result).toBe("merged");
    expect(branchOf(at, "task-a")).toBe(at.tip());
    expect(await noticed(at, tree, head)).toEqual([]);
  });

  it("is a push for a person's commit there", async ({ at }) => {
    const { tree, head, land } = pullOf(at, []);
    const { theirs, env } = pushedMeanwhile(at, "task-a");
    expect((await land(env)).outputs?.result).toBe("behind");
    expect(await noticed(at, tree, head)).toMatchObject([
      { payload: { kind: "push", noticed: { commit: theirs, commits: 1 } } },
    ]);
  });
});
