/**
 * What `factory/land/mend.mjs` learns before it acts: which commit and check the task is about,
 * what the forge says of one more run, and which of several commits broke the check.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import {
  commitAt,
  jobsOf,
  redAgain,
  requires,
  RERUNS,
  runOf,
} from "./mend-forge.js";
import { it, type Mending, REVERT, TASK } from "./mend-setup.js";

describe.concurrent("mend.mjs and the item that started the task", () => {
  // A program without `.exe` cannot be put on the PATH of Windows' shell this way.
  it.skipIf(process.platform === "win32")(
    "reads the commit and the check from the task's record",
    async ({ m }) => {
      const red = m.broken();
      const shown = { trigger: { automation: "main-red", key: `${red}:test` } };
      const bin = join(m.dir, "bin");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "ofs"),
        `#!/bin/sh\n[ "$*" = "show ${TASK} --json" ] && echo '${JSON.stringify(shown)}'\n`,
        { mode: 0o755 },
      );
      const PATH = `${bin}:${m.gh.env["PATH"] ?? ""}`;
      const r = await m.run(red, { MEND_KEY: "", PATH });
      expect(r.facts?.red, r.err).toBe(red);
    },
  );

  it("fails with what to do when the task names no commit", async ({ m }) => {
    const r = await m.run("", { MEND_KEY: "main", OFS_TASK_ID: "" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("names no red commit");
  });
});

describe.concurrent("mend.mjs and the forge", () => {
  it("has the forge run the failed check once more, and says flaky when it passes", async ({
    m,
  }) => {
    const red = m.breaks();
    const failed = commitAt(red, [{ how: "FAILURE" }]);
    m.gh.script([requires(), failed, runOf(red, 1, "failure"), RERUNS]);
    expect(await m.run(red)).toMatchObject({
      code: 75,
      waiting: "mend: test failed; the forge runs its failed jobs once more",
    });
    // The forge may show the old attempt for a moment: it is not asked a second time.
    expect((await m.run(red)).code).toBe(75);
    m.gh.script([requires(), commitAt(red, [{ running: true }])]);
    expect((await m.run(red)).waiting).toContain("have not ended");
    expect(m.gh.calls().filter((call) => call.args[0] === "run")).toHaveLength(
      1,
    );

    m.gh.script([
      requires(),
      commitAt(red, [{}]),
      runOf(red, 2, "success"),
      jobsOf(1),
    ]);
    const before = m.head();
    const r = await m.run(red, REVERT);
    expect(r, r.err).toMatchObject({
      code: 0,
      result: "flaky",
      jobs: ["linux-tests: Tests"],
    });
    expect(r.reason).toContain("the check is flaky: test failed on");
    expect(m.head()).toBe(before);
    expect(m.checksRun()).toBe(0);
    expect(m.at.tip()).toBe(red);
  });

  it("says so when the forge does not take the request to run it again", async ({
    m,
  }) => {
    const red = m.breaks();
    m.gh.script([
      requires(),
      commitAt(red, [{ how: "FAILURE" }]),
      runOf(red, 1, "failure"),
      { ...RERUNS, exitCode: 1, stderr: "too old to run again" },
    ]);
    const r = await m.run(red);
    expect(r.code, r.err).toBe(75);
    expect(r.waiting).toContain("the forge did not take the request");
    expect(r.waiting).toContain("too old to run again");
  });

  it("leaves everything alone when a later commit made the target green", async ({
    m,
  }) => {
    const red = m.breaks();
    const tip = m.land("Repair it", { "broken.txt": null });
    m.gh.script([...redAgain(red), commitAt(tip, [{}])]);
    const before = m.head();
    const r = await m.run(red, REVERT);
    expect(r.result, r.err).toBe("green");
    expect(m.head()).toBe(before);
  });
});

/** Three commits since the green one; the second breaks the check, and the last is red. */
function three(m: Mending) {
  const first = m.land("Add one", { "one.txt": "1\n" });
  const second = m.breaks();
  const third = m.land("Add three", { "three.txt": "3\n" });
  m.gh.script([
    ...redAgain(third),
    commitAt(second, [{ how: "SKIPPED" }]),
    commitAt(first, []),
    commitAt(m.green, [{}]),
  ]);
  return { first, second, third };
}

describe.concurrent("mend.mjs, with several suspects", () => {
  it("bisects with the factory's own check and names the second of three", async ({
    m,
  }) => {
    const { first, second, third } = three(m);
    const r = await m.run(third, REVERT);
    expect(r.result, r.err).toBe("revert");
    expect(r.facts?.suspects.map((one) => one.sha)).toEqual([
      first,
      second,
      third,
    ]);
    expect(r.facts?.suspect?.sha).toBe(second);
    expect(r.facts?.found).toBe("bisected in 2 checks");
    // Two for the bisection, one for the revert.
    expect(m.checksRun()).toBe(3);
    expect(existsSync(join(m.tree, "broken.txt"))).toBe(false);
    expect(existsSync(join(m.tree, "three.txt"))).toBe(true);
  });

  it("stops at its bound of checks, or of time, and asks", async ({ m }) => {
    const { third } = three(m);
    const few = await m.run(third, { ...REVERT, MEND_BISECT_CHECKS: "1" });
    expect(few.result, few.err).toBe("ask");
    expect(few.facts?.suspect).toBeNull();
    expect(few.reason).toContain("stopped at its bound after 1 checks");
    expect(m.checksRun()).toBe(1);

    const short = await m.run(third, {
      ...REVERT,
      MEND_BISECT_SECONDS: "0.001",
    });
    expect(short.result, short.err).toBe("ask");
    expect(short.reason).toContain("stopped at its bound");
    expect(m.leftovers()).toEqual([]);
  });

  it("asks when the check does not fail here, and when no green commit is near", async ({
    m,
  }) => {
    const { third } = three(m);
    const passes = await m.run(third, {
      ...REVERT,
      LAND_CHECK: 'node -e "process.exit(0)"',
    });
    expect(passes.result, passes.err).toBe("ask");
    expect(passes.reason).toContain("the check does not fail here (3 checks)");
    const far = await m.run(third, { MEND_SUSPECTS: "2" });
    expect(far.result, far.err).toBe("ask");
    expect(far.reason).toContain("no green commit among the last 2");
  });
});
