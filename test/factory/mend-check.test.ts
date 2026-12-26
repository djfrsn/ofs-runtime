// @module-tag protection
/**
 * What `factory/land/mend.mjs` does so that a red target is short when no green commit has the
 * tree of the revert: it is checked once for the mending, the delivery and the landing, and that
 * check runs beside the forge's rerun. A proven revert is in `mend-proof.test.ts`.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { appears, isRunning } from "./direct-repos.js";
import {
  commitAt,
  jobsOf,
  redAgain,
  type Reported,
  requires,
  RERUNS,
  runOf,
} from "./mend-forge.js";
import { it, type Mending, SCRIPT } from "./mend-setup.js";
import { LANDS, MENDS, RED, stagesOf } from "./mend-stages.js";

describe("a revert no commit proves", BESIDE, () => {
  it("is checked once for the mending, the delivery and the landing", async ({
    m,
  }) => {
    const { spared, mend, land } = stagesOf(m);
    const { red } = m.buried();
    const mended = await mend(red);
    expect(mended.result, mended.err).toBe("revert");
    expect(mended.provenBy).toBeUndefined();
    expect(m.checksRun()).toBe(1);
    const delivered = await spared(red);
    expect(delivered.code, delivered.err).toBe(0);
    expect(delivered.out).toContain("it passed on this same tree");
    const landed = await land(red);
    expect(landed.result, landed.err).toBe("merged");
    expect(landed.checked).toContain("the mend stage's check");
    expect(m.at.tip()).toBe(landed.commit);
    expect(m.checksRun()).toBe(1);
  });

  it.for<[string, Reported[]]>([
    ["failed", RED],
    ["is missing", []],
    ["has not ended", [{ running: true }]],
  ])(
    "is checked once when a required check of the commit with its tree %s",
    async ([, checks], { m }) => {
      const { treeAt, spared, mend } = stagesOf(m);
      const same = m.land("Add one", { "one.txt": "1\n" });
      const red = m.breaks();
      m.gh.script([
        ...redAgain(red),
        commitAt(same, checks),
        commitAt(m.green, [{}]),
      ]);
      // Which tree each run was on: the bisection runs on the red one too.
      const body = `const fs = require("node:fs");
const red = fs.existsSync("broken.txt");
fs.appendFileSync(${JSON.stringify(m.checks)}, red ? "red\\n" : "revert\\n");
process.exit(red ? 1 : 0);`;
      const LAND_CHECK = `node "${m.at.checkFile("which.cjs", body)}"`;
      const mended = await mend(red, { ...MENDS, LAND_CHECK });
      expect(mended.result, mended.err).toBe("revert");
      expect(mended.provenBy).toBeUndefined();
      expect(treeAt(m.head())).toBe(treeAt(same));
      expect((await spared(red)).code).toBe(0);
      const landed = await m.run(red, { ...LANDS, LAND_CHECK }, ["land"]);
      expect(landed.result, landed.err).toBe("merged");
      const runs = readFileSync(m.checks, "utf8").trim().split("\n");
      expect(runs.toSorted()).toEqual(["red", "revert"]);
    },
  );

  it("does not land when that one check is red", async ({ m }) => {
    const { spared, unasked, mend } = stagesOf(m);
    const red = m.land("Break one thing", { "other.txt": "o\n" });
    const tip = m.land("Break it more", { "broken.txt": "x\n" });
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, RED),
      commitAt(m.green, [{}]),
    ]);
    const mended = await mend(red);
    expect(mended.result, mended.err).toBe("fix");
    expect(m.checksRun()).toBe(1);
    expect((await spared(red)).code).toBe(1);
    expect(await unasked(red)).toBe(false);
    expect(m.at.tip()).toBe(tip);
  });
});

/** The forge before the rerun has ended, with what it says to the request for it. */
const failedOnce = (m: Mending, red: string, tip: string) => [
  requires(),
  commitAt(red, RED),
  runOf(red, 1, "failure"),
  RERUNS,
  commitAt(tip, RED),
  commitAt(m.green, [{}]),
];

describe("the check beside the forge's rerun", BESIDE, () => {
  it("starts when the rerun was asked for, and is stopped with all it started when that passes", async ({
    m,
    // The test's own: the imported one's `poll` loses its test when one beside it ends.
    expect: expectHere,
  }) => {
    const { red, tip } = m.buried();
    m.gh.script(failedOnce(m, red, tip));
    // A check that never ends, with a child of its own.
    const body = `const { spawn } = require("node:child_process");
const { renameSync, writeFileSync } = require("node:fs");
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
const file = ${JSON.stringify(m.checks)};
writeFileSync(file + ".new", process.pid + " " + child.pid);
renameSync(file + ".new", file);
setInterval(() => {}, 1000);`;
    const file = join(m.dir, "beside.json");
    writeFileSync(file, "");
    const mending = spawn(process.execPath, [SCRIPT], {
      cwd: m.tree,
      env: {
        ...m.given(red, file),
        ...MENDS,
        LAND_CHECK: `node "${m.at.checkFile("endless.cjs", body)}"`,
        MEND_LOOK_SECONDS: "0.2",
      },
      stdio: "ignore",
    });
    const ended = once(mending, "exit");
    await appears(m.checks);
    const pids = readFileSync(m.checks, "utf8").split(" ").map(Number);
    for (const pid of pids) m.at.mine(pid);
    expect(pids.map(isRunning)).toEqual([true, true]);
    const asked = m.gh.calls().filter((call) => call.args[0] === "run");
    expect(asked).toHaveLength(1);

    m.gh.script([
      requires(),
      commitAt(red, [{}]),
      runOf(red, 2, "success"),
      jobsOf(1),
    ]);
    expect((await ended)[0]).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      result: "flaky",
      times: { check: { started: expect.any(String) } },
    });
    await expectHere.poll(() => pids.map(isRunning)).toEqual([false, false]);
    expect(m.leftovers()).toEqual([]);
    expect(m.head()).toBe(m.green);
    expect(m.at.tip()).toBe(tip);
    expect(existsSync(m.at.slot)).toBe(false);
  });

  it("is not run again when the rerun fails after it, and the outputs say how long each part took", async ({
    m,
  }) => {
    const { mend } = stagesOf(m);
    const { red, tip } = m.buried();
    m.gh.script(failedOnce(m, red, tip));
    expect((await mend(red)).code).toBe(75);
    expect(m.checksRun()).toBe(1);
    // A later look at a rerun that still goes starts nothing.
    m.gh.script([runOf(red, 2), ...failedOnce(m, red, tip)]);
    expect((await mend(red)).code).toBe(75);
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, RED),
      commitAt(m.green, [{}]),
    ]);
    const r = await mend(red);
    expect(r.result, r.err).toBe("revert");
    expect(m.checksRun()).toBe(1);
    expect(r.times).toMatchObject({
      failed: "2026-01-01T00:10:00Z",
      rerun: { asked: expect.any(String), ended: "2026-01-01T00:10:00Z" },
      check: { started: expect.any(String), ended: expect.any(String) },
      decided: expect.any(String),
      seconds: {
        rerun: expect.any(Number),
        check: expect.any(Number),
        untilDecided: expect.any(Number),
      },
    });
  });

  it("names no time of a check when none ran", async ({ m }) => {
    const { mend } = stagesOf(m);
    const red = m.broken();
    const r = await mend(red);
    expect(r.times).toMatchObject({
      failed: "2026-01-01T00:10:00Z",
      rerun: { ended: "2026-01-01T00:10:00Z" },
    });
    expect(r.times?.check).toBeUndefined();
    expect(r.out).toContain("mend: seconds: untilBegan ");
  });

  it.for<[string, string, string]>([
    [
      "because the run has not ended",
      "run 41 cannot be rerun; This workflow is already running",
      "asking for the rerun again later",
    ],
    [
      "in other words, and the run then turns out to go on",
      "HTTP 403: Forbidden",
      "did not take the request",
    ],
  ])(
    "asks again later when the forge refuses the rerun %s",
    async ([, says, waits], { m }) => {
      const { mend } = stagesOf(m);
      const red = m.breaks();
      const asks = () =>
        m.gh.calls().filter((call) => call.args[0] === "run").length;
      const before = [requires(), commitAt(red, RED), commitAt(m.green, [{}])];
      m.gh.script([
        ...before,
        runOf(red, 1, "failure"),
        { ...RERUNS, exitCode: 1, stderr: says },
      ]);
      const refused = await mend(red);
      expect(refused.code, refused.err).toBe(75);
      expect(refused.waiting).toContain(waits);
      expect(asks()).toBe(1);
      m.gh.script([...before, runOf(red, 1)]);
      expect((await mend(red)).waiting).toContain("its run has not ended");
      m.gh.script([...before, runOf(red, 1, "failure"), RERUNS]);
      expect(await mend(red)).toMatchObject({
        code: 75,
        waiting: "mend: test failed; the forge runs its failed jobs once more",
      });
      expect(asks()).toBe(2);
    },
  );
});
