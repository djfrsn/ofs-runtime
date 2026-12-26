// @module-tag protection
/**
 * `factory/land/direct.mjs` on real repositories: a task's branch lands on the base branch of a
 * bare origin as one squash commit, on the factory's own check, with git alone or with a pull
 * request. The slot, a base that moves and what a killed landing leaves are in
 * `direct-slot.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { REASON_LIMIT, RULES } from "../../factory/land/direct.mjs";
import { BESIDE } from "../helpers/beside.js";
import { fakeGh } from "../helpers/fake-gh.js";
import { CHECK, git, it, type Landing, refuseUpdates } from "./direct-repos.js";
import { PR_URL, QUEUE_SCRIPT } from "./queue-forge.js";

/** A `PATH` without `gh`, as a machine with git alone has it. */
const noGh = (at: Landing) => fakeGh(at.dir, [], { found: false }).env;

describe("a direct landing with git alone", BESIDE, () => {
  it("puts the branch on the base as one squash commit, with no gh on the PATH", async ({
    at,
  }) => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    git(a, "commit", "-q", "--allow-empty", "-m", "Say more about a");

    const ran = await at.run(a, noGh(at));

    expect(ran.code, ran.err).toBe(0);
    expect(ran.outputs?.result).toBe("merged");
    expect(ran.outputs?.commit).toBe(at.tip());
    expect(ran.outputs?.checked).toContain("the delivery's check");
    // One commit more, whose only parent is the old tip and whose tree is the branch's.
    const tree = git(a, "rev-parse", "HEAD^{tree}");
    expect(git(at.origin, "log", "-1", "--format=%P%n%T%n%B", "main")).toBe(
      `${before}\n${tree}\nAdd a.txt\n\n- Say more about a`,
    );
    expect(at.leftovers()).toEqual([]);
  });

  it("says behind for a textual conflict and leaves the base alone", async ({
    at,
  }) => {
    const a = at.task("task-a", { "README.md": "from a\n" });
    const b = at.task("task-b", { "README.md": "from b\n" });
    const landed = at.putOnBase(a);

    const ran = await at.run(b, { LAND_CHECK: CHECK });

    expect(ran.code, ran.err).toBe(0);
    expect(ran.outputs).toEqual({
      result: "behind",
      reason: `the task's branch conflicts with main at ${landed}`,
    });
    expect(at.tip()).toBe(landed);
    expect(at.leftovers()).toEqual([]);
  });

  it("says behind when the base moved and the factory names no check of its own", async ({
    at,
  }) => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const b = at.task("task-b", { "b.txt": "b\n" });
    const landed = at.putOnBase(a);

    const ran = await at.run(b);

    expect(ran.outputs?.result, ran.err).toBe("behind");
    expect(ran.outputs?.reason).toContain("no LAND_CHECK is set");
    expect(at.tip()).toBe(landed);

    // The delivery takes the base in; the branch then holds its tip and lands unchecked again.
    git(b, "fetch", "-q", "origin", "main");
    git(b, "merge", "-q", "--no-edit", "FETCH_HEAD");
    const again = await at.run(b);
    expect(again.outputs?.result, again.err).toBe("merged");
    expect(at.subjects()).toEqual(["Add b.txt", "Add a.txt", "initial"]);
    expect(git(at.origin, "rev-parse", "main^")).toBe(landed);
  });
});

describe(
  "a direct landing that checks, is refused or runs twice",
  BESIDE,
  () => {
    it("runs the check on the combination and lands on top of what landed meanwhile", async ({
      at,
    }) => {
      const a = at.task("task-a", { "a.txt": "a\n" });
      const b = at.task("task-b", { "b.txt": "b\n" });
      at.putOnBase(a);
      // Passes only where both changes are: the branch alone has no a.txt.
      const both = at.checkFile(
        "both.cjs",
        'const fs = require("node:fs"); for (const f of ["a.txt", "b.txt"]) fs.readFileSync(f);',
      );

      const ran = await at.run(b, { LAND_CHECK: CHECK, CHECK_FILE: both });

      expect(ran.outputs?.result, ran.err).toBe("merged");
      expect(ran.outputs?.checked).toBe("LAND_CHECK");
      expect(at.subjects()).toEqual(["Add b.txt", "Add a.txt", "initial"]);
      expect(at.leftovers()).toEqual([]);
    });

    it("names the commit by LAND_TITLE and LAND_BODY, and keeps its settings from the check, whose tests may read the same names, and the end of its output in the note", async ({
      at,
    }) => {
      const a = at.task("task-a", { "a.txt": "a\n" });
      const names = at.checkFile(
        "names.cjs",
        'const seen = Object.keys(process.env).filter((n) => /^(LAND_|MEND_|PULL_REQUEST$|OFS_OUTPUTS_FILE$)/.test(n)); if (seen.length > 0 || !process.env.OFS_TASK_ID) { console.error(seen.join(" ")); process.exit(1); }' +
          'console.log("x".repeat(50000)); console.log("4242 tests passed");',
      );

      const ran = await at.run(a, {
        LAND_CHECK: CHECK,
        CHECK_FILE: names,
        ...noGh(at),
        LAND_TITLE: "Greet the reader",
        LAND_BODY: "Why: nobody did.",
        MEND_STRATEGY: "strategy.mjs",
        OFS_TASK_ID: "t-1",
      });

      expect(ran.outputs?.result, ran.outputs?.reason).toBe("merged");
      expect(git(at.origin, "log", "-1", "--format=%B", "main")).toBe(
        "Greet the reader\n\nWhy: nobody did.",
      );
      // The end of what the check printed, capped.
      const note = ran.outputs?.note ?? "";
      expect(note).toMatch(/^the landing check passed: …x/);
      expect(note).toMatch(/4242 tests passed$/);
      expect(note.length).toBeLessThanOrEqual(REASON_LIMIT);
    });

    it("says failed with the end of the check's output, capped, and leaves the base alone", async ({
      at,
    }) => {
      const before = at.tip();
      const a = at.task("task-a", { "a.txt": "a\n" });
      const loud = at.checkFile(
        "loud.cjs",
        'console.log("x".repeat(50000)); console.error("the test of greetings failed"); process.exit(3);',
      );

      const ran = await at.run(a, { LAND_CHECK: CHECK, CHECK_FILE: loud });

      expect(ran.code, ran.err).toBe(0);
      expect(ran.outputs?.result).toBe("failed");
      const reason = ran.outputs?.reason ?? "";
      expect(reason).toContain("the landing check failed (exit code 3)");
      // Windows reads the check's two pipes, so the last words of either can be the end.
      if (process.platform === "win32")
        expect(reason, JSON.stringify(reason)).toMatch(
          /(the test of greetings failed|x)$/,
        );
      else
        expect(
          reason.endsWith("the test of greetings failed"),
          JSON.stringify(reason),
        ).toBe(true);
      expect(reason.length).toBeLessThanOrEqual(REASON_LIMIT);
      expect(at.tip()).toBe(before);
      expect(at.leftovers()).toEqual([]);
    });
  },
);

describe(
  "a direct landing's check: what it leaves and how long it may take",
  BESIDE,
  () => {
    it("refuses a check's bound that does not fit inside the stage's limit, before it checks", async ({
      at,
    }) => {
      const before = at.tip();
      const a = at.task("task-a", { "a.txt": "a\n" });
      const ran = join(at.dir, "ran");
      const check = {
        LAND_CHECK: CHECK,
        CHECK_FILE: at.checkFile(
          "says.cjs",
          `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "");`,
        ),
      };
      for (const bound of ["240", "2700", ""]) {
        const refused = await at.run(a, {
          ...check,
          LAND_CHECK_TIMEOUT_SECONDS: bound,
          OFS_STAGE_TIMEOUT_SECONDS: "240",
        });
        expect(refused.code, refused.err).toBe(0);
        expect(refused.outputs?.result).toBe("failed");
        // An empty bound is the default, 1800.
        expect(refused.outputs?.reason).toContain(
          `LAND_CHECK_TIMEOUT_SECONDS is ${bound || "1800 (its default)"}`,
        );
        expect(refused.outputs?.reason).toContain(
          "x-ofs.run.timeoutSeconds is 240",
        );
      }
      expect(existsSync(ran)).toBe(false);
      expect(at.tip()).toBe(before);
      expect(at.leftovers()).toEqual([]);

      const fits = await at.run(a, {
        ...check,
        LAND_CHECK_TIMEOUT_SECONDS: "239",
        OFS_STAGE_TIMEOUT_SECONDS: "240",
      });
      expect(fits.outputs?.result, fits.err).toBe("merged");
      expect(existsSync(ran)).toBe(true);
    });

    it("stops a check at its bound and says failed", async ({ at }) => {
      const before = at.tip();
      const a = at.task("task-a", { "a.txt": "a\n" });
      const hangs = at.checkFile("hangs.cjs", "setInterval(() => {}, 1000);");

      const ran = await at.run(a, {
        LAND_CHECK: CHECK,
        CHECK_FILE: hangs,
        LAND_CHECK_TIMEOUT_SECONDS: "1",
      });

      expect(ran.outputs?.result, ran.err).toBe("failed");
      expect(ran.outputs?.reason).toContain("did not end within 1 seconds");
      expect(at.tip()).toBe(before);
      expect(at.leftovers()).toEqual([]);
    });

    it("says failed in a plain sentence when a rule of the remote refuses the push", async ({
      at,
    }) => {
      const before = at.tip();
      const a = at.task("task-a", { "a.txt": "a\n" });
      refuseUpdates(at.origin, "main takes changes through its queue only");

      const ran = await at.run(a);

      expect(ran.code, ran.err).toBe(0);
      expect(ran.outputs?.result).toBe("failed");
      expect(ran.outputs?.reason).toContain(
        `origin refused the push to main, which had not moved: ${RULES}.`,
      );
      expect(ran.outputs?.reason).toContain(
        "set LAND_BY to queue, merge or person",
      );
      expect(ran.outputs?.reason).toContain(
        "The remote said: main takes changes through its queue only",
      );
      // Nothing of the remote's address, which can carry a credential.
      expect(ran.outputs?.reason).not.toContain(at.dir);
      expect(at.tip()).toBe(before);
      expect(git(a, "for-each-ref", "refs/ofs")).toBe("");
      expect(at.leftovers()).toEqual([]);
    });

    it("answers a second run after its own push with the same commit and pushes nothing", async ({
      at,
    }) => {
      const a = at.task("task-a", { "a.txt": "a\n" });
      const first = await at.run(a);
      const landed = at.tip();
      expect(first.outputs?.commit).toBe(landed);
      // Another change lands after it: the commit is no longer the tip.
      const b = at.task("task-b", { "b.txt": "b\n" });
      git(b, "fetch", "-q", "origin", "main");
      git(b, "merge", "-q", "--no-edit", "FETCH_HEAD");
      const tip = at.putOnBase(b);

      const second = await at.run(a, { LAND_CHECK: "node -e process.exit(1)" });

      // With what the first one checked, which a stop right after its push would have left unsaid.
      expect(second.outputs).toEqual({
        result: "merged",
        commit: landed,
        checked: first.outputs?.checked,
        ran: "",
        moved: "0",
      });
      expect(first.outputs?.checked).toContain("the delivery's check");
      expect(at.tip()).toBe(tip);
    });

    it("refuses to run with a merge driver of the checkout's own configuration", async ({
      at,
    }) => {
      const before = at.tip();
      const a = at.task("task-a", { "a.txt": "a\n" });
      git(at.work, "config", "merge.mine.driver", "node take-mine.js %A %B");
      const ran = await at.run(a);
      expect(ran.code).toBe(1);
      expect(ran.err).toContain("sets a merge driver or a filter");
      expect(at.tip()).toBe(before);
      expect(at.leftovers()).toEqual([]);
    });

    it("refuses a base or a time that is not one, with a sentence", async ({
      at,
    }) => {
      const a = at.task("task-a", { "a.txt": "a\n" });
      const base = await at.run(a, { LAND_BASE: "--force" });
      expect(base.code).toBe(1);
      expect(base.err).toContain("LAND_BASE is --force");
      const time = await at.run(a, { LAND_CHECK_TIMEOUT_SECONDS: "soon" });
      expect(time.code).toBe(1);
      expect(time.err).toContain("LAND_CHECK_TIMEOUT_SECONDS is soon");
    });
  },
);

/** The pull request as the fake `gh` reads it. */
const view = (state: string) => ({
  match: ["pr", "view", PR_URL],
  stdout: JSON.stringify({
    number: 7,
    title: "Greet the reader",
    body: "## Summary\r\n\r\nA greeting.",
    state,
    baseRefName: "main",
    mergeCommit: state === "MERGED" ? { oid: "d".repeat(40) } : null,
  }),
});

describe("a direct landing with a pull request", BESIDE, () => {
  it("names the commit as the forge's squash would and closes the pull request with it", async ({
    at,
  }) => {
    const gh = fakeGh(at.dir, [
      view("OPEN"),
      { match: ["pr", "close", PR_URL] },
    ]);
    const a = at.task("task-a", { "a.txt": "a\n" });

    const ran = await at.run(a, { ...gh.env, PULL_REQUEST: PR_URL });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(git(at.origin, "log", "-1", "--format=%B", "main").trim()).toBe(
      "Greet the reader (#7)\n\n## Summary\n\nA greeting.",
    );
    const close = gh.calls().find((call) => call.args[1] === "close");
    expect(close?.args.slice(0, 4)).toEqual([
      "pr",
      "close",
      PR_URL,
      "--comment",
    ]);
    expect(close?.args[4]).toContain(`Landed on main as ${at.tip()}`);
    // Read again before the close: what was read before the check can be old.
    expect(gh.calls().map((call) => call.args[1])).toEqual([
      "view",
      "view",
      "close",
    ]);
  });

  it("lands with git alone and says the pull request was left open when gh is not there", async ({
    at,
  }) => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const ran = await at.run(a, { ...noGh(at), PULL_REQUEST: PR_URL });
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.commit).toBe(at.tip());
    expect(ran.outputs?.note).toBe(
      "the pull request was left open: gh is not on the PATH",
    );
    expect(at.subjects()).toEqual(["Add a.txt", "initial"]);
  });

  it("waits when gh is there and does not read the pull request, and lands nothing", async ({
    at,
  }) => {
    const before = at.tip();
    const gh = fakeGh(at.dir, [
      { match: ["pr", "view", PR_URL], exitCode: 1, stderr: "HTTP 502" },
    ]);
    const a = at.task("task-a", { "a.txt": "a\n" });
    const ran = await at.run(a, { ...gh.env, PULL_REQUEST: PR_URL });
    expect(ran.code, ran.err).toBe(75);
    expect(ran.outputs).toEqual({
      waiting: "landing: gh could not read the pull request, asking again",
    });
    expect(at.tip()).toBe(before);
    expect(at.leftovers()).toEqual([]);
  });

  it("still says merged when the forge does not close the pull request", async ({
    at,
  }) => {
    const gh = fakeGh(at.dir, [
      view("OPEN"),
      { match: ["pr", "close", PR_URL], exitCode: 1, stderr: "HTTP 502" },
    ]);
    const a = at.task("task-a", { "a.txt": "a\n" });
    const ran = await at.run(a, { ...gh.env, PULL_REQUEST: PR_URL });
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.note).toBe(
      "the pull request was left open: gh could not close it",
    );
  });

  it("reads a pull request a person merged as merged, and one closed as an error", async ({
    at,
  }) => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    const merged = await at.run(a, {
      ...fakeGh(at.dir, [view("MERGED")]).env,
      PULL_REQUEST: PR_URL,
    });
    expect(merged.outputs).toEqual({
      result: "merged",
      commit: "d".repeat(40),
    });
    const closed = await at.run(a, {
      ...fakeGh(at.dir, [view("CLOSED")]).env,
      PULL_REQUEST: PR_URL,
    });
    expect(closed.code).toBe(1);
    expect(closed.err).toContain("was closed without being landed");
    expect(at.tip()).toBe(before);
    expect(at.leftovers()).toEqual([]);
  });
});

describe("LAND_BY: direct through queue.mjs", BESIDE, () => {
  it("hands the run to the direct landing, which needs no pull request", async ({
    at,
  }) => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const file = join(at.dir, "outputs-queue.json");
    const ran = spawnSync(process.execPath, [QUEUE_SCRIPT], {
      cwd: a,
      encoding: "utf8",
      env: {
        ...process.env,
        ...noGh(at),
        LAND_BY: "direct",
        OFS_OUTPUTS_FILE: file,
      },
    });
    expect(ran.status, ran.stderr).toBe(0);
    expect(at.subjects()).toEqual(["Add a.txt", "initial"]);
  });
});
