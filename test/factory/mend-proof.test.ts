/**
 * What `factory/land/mend.mjs` does so that a red target is short: a revert with the tree of a
 * green commit is not checked at all, any other is checked once for the mending, the delivery and
 * the landing, and that check runs beside the forge's rerun. And the `ship` gate's condition.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appears, git, isRunning } from "./direct-repos.js";
import {
  commitAt,
  jobsOf,
  redAgain,
  type Reported,
  requires,
  RERUNS,
  runOf,
} from "./mend-forge.js";
import {
  LAND,
  makeMending,
  type Mending,
  REVERT,
  SCRIPT,
  STRATEGIES,
} from "./mend-setup.js";

/** The settings of the stage `mend` in this repository's factory. */
const MENDS = { ...REVERT, LAND_BY: "direct", MEND_PROVEN_REVERT: "land" };
/** And of its stage `land`. */
const LANDS = { LAND_BY: "direct", LAND_BASE: "main" };
const RED: Reported[] = [{ how: "FAILURE" }];

let m: Mending;
beforeEach(() => {
  m = makeMending();
});
afterEach(() => {
  m.cleanUp();
});

const treeAt = (commit: string) =>
  git(m.at.work, "rev-parse", `${commit}^{tree}`);
/** Main's newest commit as the runtime's log has it when the task is delivered. */
let synced = "";
const at = () => ({ OFS_TASK_BASE: synced });
/** Whether the delivery's check is spared, and whether the gate stays closed. */
const spared = (red: string) => m.run(red, at(), ["proven", "main"]);
const unasked = (red: string) =>
  m.run(red, at(), ["unasked", "main"]).code === 0;
/** The stage `mend`, and then what the delivery's sync finds. */
const mend = (red: string, env: NodeJS.ProcessEnv = MENDS) => {
  const ran = m.run(red, env);
  synced = m.at.tip();
  return ran;
};
const land = (red: string) => m.run(red, LANDS, ["land"]);

describe("a revert with the tree of a commit whose required checks passed", () => {
  it("goes from the mending through the delivery to main without a check, naming that commit", () => {
    const red = m.broken();

    const mended = mend(red);
    expect(mended.result, mended.err).toBe("revert");
    expect(mended.provenBy).toBe(m.green);
    expect(mended.reason).toContain(m.green);

    const delivered = spared(red);
    expect(delivered.code, delivered.err).toBe(0);
    expect(delivered.out).toContain(`the tree is that of ${m.green}`);
    expect(unasked(red)).toBe(true);

    const landed = land(red);
    expect(landed.result, landed.err).toBe("merged");
    expect(landed.checked).toContain(`the tree is that of ${m.green}`);
    expect(m.at.tip()).toBe(landed.commit);
    git(m.at.work, "fetch", "-q", "origin", "main");
    expect(treeAt("FETCH_HEAD")).toBe(treeAt(m.green));
    expect(m.checksRun()).toBe(0);
  });

  it("is checked at the landing when something else landed meanwhile", () => {
    const red = m.broken();
    expect(mend(red).result).toBe("revert");
    m.land("Add a file", { "other.txt": "o\n" });
    // The gate opens: what would land is not what the commit proves.
    expect(unasked(red)).toBe(false);
    const landed = land(red);
    expect(landed.result, landed.err).toBe("merged");
    expect(landed.checked).toBe("LAND_CHECK");
    expect(m.checksRun()).toBe(1);
  });

  it("is checked at the delivery when the forge no longer says so, or the branch has changed", () => {
    const red = m.broken();
    expect(mend(red).result).toBe("revert");
    m.gh.script([requires(), commitAt(m.green, RED)]);
    expect(spared(red).code).toBe(1);
    expect(unasked(red)).toBe(false);
    m.gh.script([requires(), commitAt(m.green, [{}])]);
    expect(spared(red).code).toBe(0);
    writeFileSync(join(m.tree, "README.md"), "changed\n");
    expect(spared(red).code).toBe(1);
    expect(unasked(red)).toBe(false);
  });
});

// This factory's delivery runs a quick check where it is not spared one (quality/delivery-check.ts),
// so nothing that passes there may stand for the whole check at the landing.
describe("a mending that only the delivery's quick check has passed", () => {
  it("gets the whole check at the landing when its proof is gone", () => {
    const red = m.broken();
    expect(mend(red).result).toBe("revert");
    m.gh.script([requires(), commitAt(m.green, RED)]);
    expect(spared(red).code).toBe(1);
    expect(m.checksRun()).toBe(0);
    const landed = land(red);
    expect(landed.result, landed.err).toBe("merged");
    expect(landed.checked).toBe("LAND_CHECK");
    expect(m.checksRun()).toBe(1);
  });

  it("gets it when it is a fix, and does not land while that fails", () => {
    const red = m.broken();
    const fix = { ...MENDS, MEND_STRATEGY: STRATEGIES.fix };
    expect(mend(red, fix).result).toBe("fix");
    git(m.tree, "fetch", "-q", "origin", "main");
    git(m.tree, "merge", "-q", "--no-edit", "FETCH_HEAD");
    writeFileSync(join(m.tree, "fix.txt"), "half a fix\n");
    git(m.tree, "add", ".");
    git(m.tree, "commit", "-q", "-m", "Mend half of it");
    expect(spared(red).code).toBe(1);
    const before = m.checksRun();
    expect(land(red).result).toBe("failed");
    expect(m.at.tip()).toBe(red);

    git(m.tree, "rm", "-q", "broken.txt");
    git(m.tree, "commit", "-q", "-m", "Mend the rest");
    const landed = land(red);
    expect(landed.result, landed.err).toBe("merged");
    expect(landed.checked).toBe("LAND_CHECK");
    expect(m.checksRun()).toBe(before + 2);
  });
});

describe("what an agent of the task could write", () => {
  /** What the script keeps of a revert it left, as far as it decides anything. */
  interface Kept {
    result: string;
    unasked: boolean;
    tree: string;
    proven: string;
    suspect: string;
    checked: Record<string, { ok: boolean; command: string; ended: string }>;
  }
  /** The file the script keeps, as somebody else would write it. */
  const forge = (kept: Kept) => {
    const file = join(
      git(m.tree, "rev-parse", "--absolute-git-dir"),
      "ofs-mend.json",
    );
    writeFileSync(file, JSON.stringify(kept));
  };

  it("spares no check and closes no gate for a change that is no revert", () => {
    synced = m.at.tip();
    writeFileSync(join(m.tree, "own.txt"), "own\n");
    git(m.tree, "add", ".");
    git(m.tree, "commit", "-q", "-m", "Own work");
    const tree = treeAt(m.head());
    forge({
      result: "revert",
      unasked: true,
      tree,
      proven: m.head(),
      suspect: m.green,
      checked: { [tree]: { ok: true, command: m.command, ended: "now" } },
    });
    // The forge calls the task's own commit green, as it does on a pull request.
    m.gh.script([requires(), commitAt(m.head(), [{}])]);
    expect(spared("0".repeat(40)).code).toBe(1);
    expect(unasked("0".repeat(40))).toBe(false);
  });

  it("does not turn the setting on: the gate reads the factory's file", () => {
    const red = m.broken();
    expect(mend(red).result).toBe("revert");
    const copy = join(m.dir, "factory");
    cpSync(join(LAND, ".."), copy, { recursive: true });
    const file = join(copy, "factory.yaml");
    const text = readFileSync(file, "utf8");
    const ask = () =>
      spawnSync(
        process.execPath,
        [join(copy, "land", "mend.mjs"), "unasked", "main"],
        { cwd: m.tree, env: { ...m.given(red, ""), ...at() } },
      ).status;
    expect(ask()).toBe(0);
    const off = text.replace(/(MEND_PROVEN_REVERT:) land$/m, "$1 ask");
    expect(off).not.toBe(text);
    writeFileSync(file, off);
    expect(ask()).toBe(1);
  });
});

describe("a revert no commit proves", () => {
  it("is checked once for the mending, the delivery and the landing", () => {
    const { red } = m.buried();
    const mended = mend(red);
    expect(mended.result, mended.err).toBe("revert");
    expect(mended.provenBy).toBeUndefined();
    expect(m.checksRun()).toBe(1);
    const delivered = spared(red);
    expect(delivered.code, delivered.err).toBe(0);
    expect(delivered.out).toContain("it passed on this same tree");
    const landed = land(red);
    expect(landed.result, landed.err).toBe("merged");
    expect(landed.checked).toContain("the mend stage's check");
    expect(m.at.tip()).toBe(landed.commit);
    expect(m.checksRun()).toBe(1);
  });

  it.each<[string, Reported[]]>([
    ["failed", RED],
    ["is missing", []],
    ["has not ended", [{ running: true }]],
  ])(
    "is checked once when a required check of the commit with its tree %s",
    (_, checks) => {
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
      const mended = mend(red, { ...MENDS, LAND_CHECK });
      expect(mended.result, mended.err).toBe("revert");
      expect(mended.provenBy).toBeUndefined();
      expect(treeAt(m.head())).toBe(treeAt(same));
      expect(spared(red).code).toBe(0);
      const landed = m.run(red, { ...LANDS, LAND_CHECK }, ["land"]);
      expect(landed.result, landed.err).toBe("merged");
      const runs = readFileSync(m.checks, "utf8").trim().split("\n");
      expect(runs.toSorted()).toEqual(["red", "revert"]);
    },
  );

  it("does not land when that one check is red", () => {
    const red = m.land("Break one thing", { "other.txt": "o\n" });
    const tip = m.land("Break it more", { "broken.txt": "x\n" });
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, RED),
      commitAt(m.green, [{}]),
    ]);
    const mended = mend(red);
    expect(mended.result, mended.err).toBe("fix");
    expect(m.checksRun()).toBe(1);
    expect(spared(red).code).toBe(1);
    expect(unasked(red)).toBe(false);
    expect(m.at.tip()).toBe(tip);
  });
});

describe("the check beside the forge's rerun", () => {
  /** The forge before the rerun has ended, with what it says to the request for it. */
  const failedOnce = (red: string, tip: string) => [
    requires(),
    commitAt(red, RED),
    runOf(red, 1, "failure"),
    RERUNS,
    commitAt(tip, RED),
    commitAt(m.green, [{}]),
  ];

  it("starts when the rerun was asked for, and is stopped with all it started when that passes", async () => {
    const { red, tip } = m.buried();
    m.gh.script(failedOnce(red, tip));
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
    await expect.poll(() => pids.map(isRunning)).toEqual([false, false]);
    expect(m.leftovers()).toEqual([]);
    expect(m.head()).toBe(m.green);
    expect(m.at.tip()).toBe(tip);
    expect(existsSync(m.at.slot)).toBe(false);
  });

  it("is not run again when the rerun fails after it, and the outputs say how long each part took", () => {
    const { red, tip } = m.buried();
    m.gh.script(failedOnce(red, tip));
    expect(mend(red).code).toBe(75);
    expect(m.checksRun()).toBe(1);
    // A later look at a rerun that still goes starts nothing.
    m.gh.script([runOf(red, 2), ...failedOnce(red, tip)]);
    expect(mend(red).code).toBe(75);
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, RED),
      commitAt(m.green, [{}]),
    ]);
    const r = mend(red);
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

  it("names no time of a check when none ran", () => {
    const red = m.broken();
    const r = mend(red);
    expect(r.times).toMatchObject({
      failed: "2026-01-01T00:10:00Z",
      rerun: { ended: "2026-01-01T00:10:00Z" },
    });
    expect(r.times?.check).toBeUndefined();
    expect(r.out).toContain("mend: seconds: untilBegan ");
  });

  it.each([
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
    (_, says, waits) => {
      const red = m.breaks();
      const asks = () =>
        m.gh.calls().filter((call) => call.args[0] === "run").length;
      const before = [requires(), commitAt(red, RED), commitAt(m.green, [{}])];
      m.gh.script([
        ...before,
        runOf(red, 1, "failure"),
        { ...RERUNS, exitCode: 1, stderr: says },
      ]);
      const refused = mend(red);
      expect(refused.code, refused.err).toBe(75);
      expect(refused.waiting).toContain(waits);
      expect(asks()).toBe(1);
      m.gh.script([...before, runOf(red, 1)]);
      expect(mend(red).waiting).toContain("its run has not ended");
      m.gh.script([...before, runOf(red, 1, "failure"), RERUNS]);
      expect(mend(red)).toMatchObject({
        code: 75,
        waiting: "mend: test failed; the forge runs its failed jobs once more",
      });
      expect(asks()).toBe(2);
    },
  );
});

describe("the ship gate's condition", () => {
  it.each([
    ["land", true],
    ["ask", false],
    ["", false],
  ])(
    "with MEND_PROVEN_REVERT %j, lets a proven revert through: %s",
    (setting, through) => {
      const red = m.broken();
      const env = { ...MENDS, MEND_PROVEN_REVERT: setting };
      expect(mend(red, env).result).toBe("revert");
      expect(unasked(red)).toBe(through);
    },
  );

  it("opens for a fix, and for a revert that needed a check", () => {
    const { red } = m.buried();
    const fix = { ...MENDS, MEND_STRATEGY: STRATEGIES.fix };
    expect(mend(red, fix).result).toBe("fix");
    expect(unasked(red)).toBe(false);
    expect(mend(red).result).toBe("revert");
    expect(unasked(red)).toBe(false);
  });

  it("opens for a proven revert of one of several suspects", () => {
    const proves = m.land("Add one", { "one.txt": "1\n" });
    const gone = m.land("Remove it", { "one.txt": null });
    const back = m.land("Add it again", { "one.txt": "1\n" });
    const red = m.breaks();
    m.gh.script([
      ...redAgain(red),
      commitAt(back, []),
      commitAt(gone, [{}]),
      commitAt(proves, [{}]),
    ]);
    const r = mend(red);
    expect(r.result, r.err).toBe("revert");
    expect(r.provenBy).toBe(proves);
    expect(unasked(red)).toBe(false);
  });

  it("opens when nothing was run again, and after a landing that failed", () => {
    const red = m.broken();
    const noRun = { ...runOf(red, 1), stdout: '{"workflow_runs":[]}' };
    m.gh.script([noRun, ...redAgain(red), commitAt(m.green, [{}])]);
    const r = mend(red);
    expect(r.facts?.rerun, r.err).toContain("not run again");
    expect(r.provenBy).toBe(m.green);
    expect(unasked(red)).toBe(false);

    m.gh.script([...redAgain(red), commitAt(m.green, [{}])]);
    expect(mend(red).result).toBe("revert");
    expect(unasked(red)).toBe(true);
    // Bounds that do not fit land nothing, and a person has to look.
    const misfit = { ...LANDS, OFS_STAGE_TIMEOUT_SECONDS: "60" };
    expect(m.run(red, misfit, ["land"]).result).toBe("failed");
    expect(unasked(red)).toBe(false);
  });

  it("refuses a value it does not know", () => {
    const r = m.run(m.broken(), { ...MENDS, MEND_PROVEN_REVERT: "yes" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("MEND_PROVEN_REVERT is yes; it is land or ask");
  });
});
