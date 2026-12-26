// @module-tag protection
/**
 * What `factory/land/direct.mjs` does about a failed check with `LAND_RECHECK`: what failed is run
 * once more, then on the base's tip, and the outcome is a landing, a wait or `broken`. Without it
 * a failed check is `failed`, as `direct.test.ts` has it. This repository's own recheck command is
 * in `recheck.test.ts`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { z } from "zod";
import { REASON_LIMIT } from "../../factory/land/direct.mjs";
import { BESIDE } from "../helpers/beside.js";
import { CHECK, git, it, type Landing, refuseUpdates } from "./direct-repos.js";

const RECHECK = 'node -e "require(process.env.RECHECK_FILE)"';
/** Fails when a file `bad` is in the worktree, whatever else is there. */
const NOT_BAD =
  'if (require("node:fs").existsSync("bad")) { console.log("bad is there"); process.exit(1); }';
const FAILS =
  'console.log("x".repeat(100000)); console.log("the greeting failed"); process.exit(3);';

/** One run of the recheck, as it wrote it down. */
const Seen = z.object({
  on: z.string(),
  cwd: z.string(),
  /** The size of the failed check's output, and whether it ends with its last words. */
  size: z.number(),
  whole: z.boolean(),
  /** The landing's settings that reached the command. */
  settings: z.array(z.string()),
  slot: z.object({ at: z.number(), check: z.number(), task: z.string() }),
  now: z.number(),
});

/**
 * The settings of a landing whose check runs `check` and whose recheck notes what it was given
 * and then runs `recheck`; `runs` are the notes.
 */
function looking(at: Landing, check: string, recheck: string) {
  const notes = join(at.dir, "notes");
  writeFileSync(notes, "");
  const note = `
    const fs = require("node:fs");
    const text = fs.readFileSync(process.env.LAND_RECHECK_OUTPUT, "utf8");
    fs.appendFileSync(${JSON.stringify(notes)}, JSON.stringify({
      on: process.env.LAND_RECHECK_ON, cwd: process.cwd(), size: text.length,
      whole: text.trimEnd().endsWith("the greeting failed"),
      settings: Object.keys(process.env).filter((n) => /^(LAND_|MEND_|PULL_REQUEST$|OFS_OUTPUTS_FILE$)/.test(n)).sort(),
      slot: JSON.parse(fs.readFileSync(${JSON.stringify(at.slot)}, "utf8")), now: Date.now(),
    }) + "\\n");
  `;
  return {
    env: {
      LAND_CHECK: CHECK,
      CHECK_FILE: at.checkFile("check.cjs", check),
      LAND_RECHECK: RECHECK,
      RECHECK_FILE: at.checkFile("recheck.cjs", note + recheck),
      OFS_TASK_ID: "t-looks1",
      MEND_STRATEGY: "strategy.mjs",
    },
    runs: () =>
      readFileSync(notes, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => Seen.parse(JSON.parse(line))),
  };
}

describe("a landing check that fails, with LAND_RECHECK", BESIDE, () => {
  it("lands a change whose failure was flaky, and names what was", async ({
    at,
  }) => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    const { env, runs } = looking(
      at,
      FAILS,
      'console.log("flaky: test/greeting.test.ts");',
    );

    const ran = await at.run(a, env);

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.commit).toBe(at.tip());
    expect(git(at.origin, "rev-parse", "main^")).toBe(before);
    expect(ran.outputs?.note).toMatch(/flaky: test\/greeting\.test\.ts$/);
    expect(ran.outputs?.checked).toContain("LAND_RECHECK");
    // With the change, and with the whole of what the check printed; then what is left. No setting of the
    // landing reached it: the check of this repository is the suite that tests the landing.
    expect(runs()).toMatchObject([
      {
        on: "change",
        whole: true,
        settings: ["LAND_RECHECK_ON", "LAND_RECHECK_OUTPUT"],
      },
      { on: "rest", whole: true },
    ]);
    expect(runs()[0]?.size).toBeGreaterThan(100_000);
    expect(at.leftovers()).toEqual([]);

    // A command that names nothing: the end of the failed check says what it was.
    const b = at.task("task-b", { "b.txt": "b\n" });
    const silent = await at.run(b, looking(at, FAILS, "").env);
    expect(silent.outputs?.note, silent.err).toMatch(/the greeting failed$/);
  });

  it("waits when the base's tip fails too, and checks again when the base has moved", async ({
    at,
  }) => {
    const breaker = at.task("breaker", { bad: "x\n" });
    const red = at.putOnBase(breaker);
    const a = at.task("task-a", { "a.txt": "a\n" });
    const { env, runs } = looking(at, NOT_BAD, NOT_BAD);

    const ran = await at.run(a, env);

    const line = `landing: main at ${red.slice(0, 12)} fails the check too, without this change; trying again later`;
    expect(ran.code, ran.err).toBe(75);
    expect(ran.outputs).toEqual({ waiting: line });
    expect(ran.out.trim()).toBe(line);
    expect(at.tip()).toBe(red);
    expect(runs().map((run) => run.on)).toEqual(["change", "base"]);
    expect(at.leftovers()).toEqual([]);

    // The next looks run nothing on the same two commits, so that a mending can take the slot.
    const again = await at.run(a, env);
    expect(again.outputs).toEqual({ waiting: line });
    expect(runs()).toHaveLength(2);
    expect(at.leftovers()).toEqual([]);

    git(breaker, "rm", "-q", "bad");
    git(breaker, "commit", "-q", "-m", "Mend main");
    at.putOnBase(breaker);
    expect((await at.run(a, env)).outputs?.result).toBe("merged");
  });

  it("says broken with the end of the output when the base passes", async ({
    at,
  }) => {
    const other = at.task("other", { "other.txt": "o\n" });
    const a = at.task("task-a", { bad: "x\n" });
    const before = at.putOnBase(other);
    const { env, runs } = looking(at, FAILS, NOT_BAD);

    const ran = await at.run(a, env);

    expect(ran.code, ran.err).toBe(0);
    expect(ran.outputs?.result).toBe("broken");
    const reason = ran.outputs?.reason ?? "";
    expect(reason).toContain("the greeting failed");
    expect(reason).toMatch(/bad is there$/);
    expect(reason.length).toBeLessThanOrEqual(REASON_LIMIT);
    // The base moved since the branch was cut: what to do first says so.
    expect(ran.outputs?.start).toContain(
      `git merge --no-ff --no-commit ${before}`,
    );
    expect(at.tip()).toBe(before);

    const [change, base] = runs();
    expect([change?.on, base?.on]).toEqual(["change", "base"]);
    // One worktree, put to the base: what the check installed is there still.
    expect(base?.cwd).toBe(change?.cwd);
    // The slot is this landing's in both runs, and its age counts from the run under way.
    for (const run of [change, base]) {
      expect(run?.slot.task).toBe("t-looks1");
      expect((run?.now ?? 0) - (run?.slot.at ?? 0)).toBeLessThan(30_000);
    }
    expect(base?.slot.at).toBeGreaterThan(change?.slot.at ?? Infinity);
    expect(base?.slot.check).not.toBe(change?.slot.check);
    expect(at.leftovers()).toEqual([]);
  });

  it("says broken for a check stopped at its limit, and does not run it again", async ({
    at,
  }) => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    const { env, runs } = looking(at, "setInterval(() => {}, 1000);", "");
    const ran = await at.run(a, { ...env, LAND_CHECK_TIMEOUT_SECONDS: "1" });
    expect(ran.outputs?.result, ran.err).toBe("broken");
    expect(ran.outputs?.reason).toContain("did not end within 1 seconds");
    expect(runs()).toEqual([]);
    expect(at.tip()).toBe(before);
    expect(at.leftovers()).toEqual([]);
  });
});

describe("what stays failed with LAND_RECHECK", BESIDE, () => {
  it("is a check whose rest fails each time, after five looks", async ({
    at,
  }) => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const { env, runs } = looking(
      at,
      FAILS,
      'if (process.env.LAND_RECHECK_ON === "rest") { console.log("the rest failed"); process.exit(1); }',
    );
    const ran = await at.run(a, env);
    expect(ran.outputs?.result, ran.err).toBe("failed");
    expect(ran.outputs?.reason).toMatch(/the rest failed$/);
    expect(runs()).toHaveLength(10);

    // A run beyond the two that the stage's limit is known to hold starts only while it fits.
    const tight = await at.run(a, {
      ...env,
      LAND_CHECK_TIMEOUT_SECONDS: "100",
      OFS_STAGE_TIMEOUT_SECONDS: "350",
    });
    expect(tight.outputs?.result, tight.err).toBe("failed");
    expect(runs()).toHaveLength(12);
  });

  it("is a push the remote refuses to a base that has not moved", async ({
    at,
  }) => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    refuseUpdates(at.origin, "no");
    const { env } = looking(at, "", "");
    for (const settings of [{ ...env, LAND_RECHECK: "" }, env]) {
      const ran = await at.run(a, settings);
      expect(ran.outputs?.result, ran.err).toBe("failed");
      expect(ran.outputs?.reason).toContain("refused the push to main");
    }
    expect(at.tip()).toBe(before);
  });

  it("is a check or a recheck the shell does not find", async ({ at }) => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const { env, runs } = looking(at, FAILS, "");
    const missing = "no-such-command-of-ofs";
    const check = await at.run(a, { ...env, LAND_CHECK: missing });
    const recheck = await at.run(a, { ...env, LAND_RECHECK: missing });
    // `cmd.exe` ends with 1 for a command it does not find when it is given one line to run, so
    // there it reads as a check that failed. What failed then passes when LAND_RECHECK runs it again,
    // and LAND_RECHECK runs once more for the rest of the check: two runs there, by design.
    if (process.platform !== "win32") {
      expect(check.outputs?.result, check.err).toBe("failed");
      expect(recheck.outputs?.result, recheck.err).toBe("failed");
      expect(recheck.outputs?.reason).toContain("LAND_RECHECK could not be");
    }
    expect(recheck.outputs?.reason ?? "").not.toContain("flaky");
    expect(runs().length).toBeLessThanOrEqual(
      process.platform === "win32" ? 2 : 1,
    );
    expect(at.leftovers()).toEqual([]);
  });

  it("is a stage's limit that does not cover the check and both runs after it", async ({
    at,
  }) => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const ranFile = join(at.dir, "ran");
    const { env } = looking(
      at,
      `require("node:fs").writeFileSync(${JSON.stringify(ranFile)}, "");`,
      "",
    );
    const bounds = {
      ...env,
      LAND_CHECK_TIMEOUT_SECONDS: "100",
      LAND_RECHECK_TIMEOUT_SECONDS: "50",
    };
    const refused = await at.run(a, {
      ...bounds,
      OFS_STAGE_TIMEOUT_SECONDS: "200",
    });
    expect(refused.outputs?.result, refused.err).toBe("failed");
    for (const named of [
      "LAND_CHECK_TIMEOUT_SECONDS is 100",
      "LAND_RECHECK_TIMEOUT_SECONDS is 50",
      "x-ofs.run.timeoutSeconds is 200",
    ])
      expect(refused.outputs?.reason).toContain(named);
    expect(existsSync(ranFile)).toBe(false);
    // The recheck's bound is the check's when it is left out: 300 seconds together.
    const byDefault = await at.run(a, {
      ...bounds,
      LAND_RECHECK_TIMEOUT_SECONDS: "",
      OFS_STAGE_TIMEOUT_SECONDS: "300",
    });
    expect(byDefault.outputs?.result, byDefault.err).toBe("failed");
    expect(existsSync(ranFile)).toBe(false);

    const fits = await at.run(a, {
      ...bounds,
      OFS_STAGE_TIMEOUT_SECONDS: "201",
    });
    expect(fits.outputs?.result, fits.err).toBe("merged");
  });
});
