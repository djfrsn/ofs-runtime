// @module-tag protection
/**
 * What `factory/land/mend.mjs` does so that a red target is short: a revert with the tree of a
 * green commit is not checked at all. And the `ship` gate's condition. A revert that needs a check
 * is in `mend-check.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { git } from "./direct-repos.js";
import { commitAt, redAgain, requires, runOf } from "./mend-forge.js";
import { it, LAND, type Mending, STRATEGIES } from "./mend-setup.js";
import { LANDS, MENDS, RED, stagesOf } from "./mend-stages.js";

describe(
  "a revert with the tree of a commit whose required checks passed",
  BESIDE,
  () => {
    it("goes from the mending through the delivery to main without a check, naming that commit", async ({
      m,
    }) => {
      const { treeAt, spared, unasked, mend, land } = stagesOf(m);
      const red = m.broken();

      const mended = await mend(red);
      expect(mended.result, mended.err).toBe("revert");
      expect(mended.provenBy).toBe(m.green);
      expect(mended.reason).toContain(m.green);

      const delivered = await spared(red);
      expect(delivered.code, delivered.err).toBe(0);
      expect(delivered.out).toContain(`the tree is that of ${m.green}`);
      expect(await unasked(red)).toBe(true);

      const landed = await land(red);
      expect(landed.result, landed.err).toBe("merged");
      expect(landed.checked).toContain(`the tree is that of ${m.green}`);
      expect(m.at.tip()).toBe(landed.commit);
      git(m.at.work, "fetch", "-q", "origin", "main");
      expect(treeAt("FETCH_HEAD")).toBe(treeAt(m.green));
      expect(m.checksRun()).toBe(0);
    });

    it("is checked at the landing when something else landed meanwhile", async ({
      m,
    }) => {
      const { unasked, mend, land } = stagesOf(m);
      const red = m.broken();
      expect((await mend(red)).result).toBe("revert");
      m.land("Add a file", { "other.txt": "o\n" });
      // The gate opens: what would land is not what the commit proves.
      expect(await unasked(red)).toBe(false);
      const landed = await land(red);
      expect(landed.result, landed.err).toBe("merged");
      expect(landed.checked).toBe("LAND_CHECK");
      expect(m.checksRun()).toBe(1);
    });

    it("is checked at the delivery when the forge no longer says so, or the branch has changed", async ({
      m,
    }) => {
      const { spared, unasked, mend } = stagesOf(m);
      const red = m.broken();
      expect((await mend(red)).result).toBe("revert");
      m.gh.script([requires(), commitAt(m.green, RED)]);
      expect((await spared(red)).code).toBe(1);
      expect(await unasked(red)).toBe(false);
      m.gh.script([requires(), commitAt(m.green, [{}])]);
      expect((await spared(red)).code).toBe(0);
      writeFileSync(join(m.tree, "README.md"), "changed\n");
      expect((await spared(red)).code).toBe(1);
      expect(await unasked(red)).toBe(false);
    });
  },
);

// This factory's delivery runs a quick check where it is not spared one (quality/delivery-check.ts),
// so nothing that passes there may stand for the whole check at the landing.
describe(
  "a mending that only the delivery's quick check has passed",
  BESIDE,
  () => {
    it("gets the whole check at the landing when its proof is gone", async ({
      m,
    }) => {
      const { spared, mend, land } = stagesOf(m);
      const red = m.broken();
      expect((await mend(red)).result).toBe("revert");
      m.gh.script([requires(), commitAt(m.green, RED)]);
      expect((await spared(red)).code).toBe(1);
      expect(m.checksRun()).toBe(0);
      const landed = await land(red);
      expect(landed.result, landed.err).toBe("merged");
      expect(landed.checked).toBe("LAND_CHECK");
      expect(m.checksRun()).toBe(1);
    });

    it("gets it when it is a fix, and does not land while that fails", async ({
      m,
    }) => {
      const { spared, mend, land } = stagesOf(m);
      const red = m.broken();
      const fix = { ...MENDS, MEND_STRATEGY: STRATEGIES.fix };
      expect((await mend(red, fix)).result).toBe("fix");
      git(m.tree, "fetch", "-q", "origin", "main");
      git(m.tree, "merge", "-q", "--no-edit", "FETCH_HEAD");
      writeFileSync(join(m.tree, "fix.txt"), "half a fix\n");
      git(m.tree, "add", ".");
      git(m.tree, "commit", "-q", "-m", "Mend half of it");
      expect((await spared(red)).code).toBe(1);
      const before = m.checksRun();
      expect((await land(red)).result).toBe("failed");
      expect(m.at.tip()).toBe(red);

      git(m.tree, "rm", "-q", "broken.txt");
      git(m.tree, "commit", "-q", "-m", "Mend the rest");
      const landed = await land(red);
      expect(landed.result, landed.err).toBe("merged");
      expect(landed.checked).toBe("LAND_CHECK");
      expect(m.checksRun()).toBe(before + 2);
    });
  },
);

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
const forge = (m: Mending, kept: Kept) => {
  const file = join(
    git(m.tree, "rev-parse", "--absolute-git-dir"),
    "ofs-mend.json",
  );
  writeFileSync(file, JSON.stringify(kept));
};

describe("what an agent of the task could write", BESIDE, () => {
  it("spares no check and closes no gate for a change that is no revert", async ({
    m,
  }) => {
    const { treeAt, sync, spared, unasked } = stagesOf(m);
    sync();
    writeFileSync(join(m.tree, "own.txt"), "own\n");
    git(m.tree, "add", ".");
    git(m.tree, "commit", "-q", "-m", "Own work");
    const tree = treeAt(m.head());
    forge(m, {
      result: "revert",
      unasked: true,
      tree,
      proven: m.head(),
      suspect: m.green,
      checked: { [tree]: { ok: true, command: m.command, ended: "now" } },
    });
    // The forge calls the task's own commit green, as it does on a pull request.
    m.gh.script([requires(), commitAt(m.head(), [{}])]);
    expect((await spared("0".repeat(40))).code).toBe(1);
    expect(await unasked("0".repeat(40))).toBe(false);
  });

  it("does not turn the setting on: the gate reads the factory's file", async ({
    m,
  }) => {
    const { at, mend } = stagesOf(m);
    const red = m.broken();
    expect((await mend(red)).result).toBe("revert");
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

describe("the ship gate's condition", BESIDE, () => {
  it.for<[string, boolean]>([
    ["land", true],
    ["ask", false],
    ["", false],
  ])(
    "with MEND_PROVEN_REVERT %j, lets a proven revert through: %s",
    async ([setting, through], { m }) => {
      const { unasked, mend } = stagesOf(m);
      const red = m.broken();
      const env = { ...MENDS, MEND_PROVEN_REVERT: setting };
      expect((await mend(red, env)).result).toBe("revert");
      expect(await unasked(red)).toBe(through);
    },
  );

  it("opens for a fix, and for a revert that needed a check", async ({ m }) => {
    const { unasked, mend } = stagesOf(m);
    const { red } = m.buried();
    const fix = { ...MENDS, MEND_STRATEGY: STRATEGIES.fix };
    expect((await mend(red, fix)).result).toBe("fix");
    expect(await unasked(red)).toBe(false);
    expect((await mend(red)).result).toBe("revert");
    expect(await unasked(red)).toBe(false);
  });

  it("opens for a proven revert of one of several suspects", async ({ m }) => {
    const { unasked, mend } = stagesOf(m);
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
    const r = await mend(red);
    expect(r.result, r.err).toBe("revert");
    expect(r.provenBy).toBe(proves);
    expect(await unasked(red)).toBe(false);
  });

  it("opens when nothing was run again, and after a landing that failed", async ({
    m,
  }) => {
    const { unasked, mend } = stagesOf(m);
    const red = m.broken();
    const noRun = { ...runOf(red, 1), stdout: '{"workflow_runs":[]}' };
    m.gh.script([noRun, ...redAgain(red), commitAt(m.green, [{}])]);
    const r = await mend(red);
    expect(r.facts?.rerun, r.err).toContain("not run again");
    expect(r.provenBy).toBe(m.green);
    expect(await unasked(red)).toBe(false);

    m.gh.script([...redAgain(red), commitAt(m.green, [{}])]);
    expect((await mend(red)).result).toBe("revert");
    expect(await unasked(red)).toBe(true);
    // Bounds that do not fit land nothing, and a person has to look.
    const misfit = { ...LANDS, OFS_STAGE_TIMEOUT_SECONDS: "60" };
    expect((await m.run(red, misfit, ["land"])).result).toBe("failed");
    expect(await unasked(red)).toBe(false);
  });

  it("refuses a value it does not know", async ({ m }) => {
    const r = await m.run(m.broken(), { ...MENDS, MEND_PROVEN_REVERT: "yes" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("MEND_PROVEN_REVERT is yes; it is land or ask");
  });
});
