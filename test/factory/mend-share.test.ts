// @module-tag protection
/**
 * One failing test on main gets one repair (`factory/land/share.mjs`; docs/delivery.md, "One failing
 * test gets one repair"): two tasks with a worktree each run `mend.mjs` about two red runs of main.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { z } from "zod";
import { BESIDE } from "../helpers/beside.js";
import { commitAgain } from "../helpers/repo-again.js";
import { git } from "./direct-repos.js";
import { forge, inBrowser, type MadeRun, type Red } from "./main-forge.js";
import { it, type Mending, RUN, TASK } from "./mend-setup.js";

const TAB = inBrowser("test/browser/next/no-ring.test.ts", "Tab alone");
const CARD = inBrowser("test/browser/next/now-card.test.ts", "one size");
const TAB_NAME = "test/browser/next/no-ring.test.ts > Tab alone";
const CARD_NAME = "test/browser/next/now-card.test.ts > one size";
const LATER = "t-later1";

/** Two commits of main in a row, both red, and the repair that each run started. */
function twoReds(m: Mending, first: Red[], second: Red[]) {
  const red = m.land("Greet louder", { "greet.txt": "HI\n" });
  const next = m.land("Add a file", { "other.txt": "o\n" });
  const runs: MadeRun[] = [
    { id: RUN + 1, sha: next, red: second, attempt: 2 },
    { id: RUN, sha: red, red: first, attempt: 2 },
    { id: RUN - 1, sha: m.green },
  ];
  const says = () => m.gh.script(forge({ main: runs }));
  says();
  m.tasks({ [TASK]: "running", [LATER]: "running" });
  const other = m.beside(LATER, RUN + 1);
  const land = async (tree: string, run: Mending["run"], file: string) => {
    git(tree, "fetch", "-q", "origin", "main");
    git(tree, "reset", "-q", "--hard", "FETCH_HEAD");
    commitAgain(tree, { [file]: "x\n" }, `Repair ${file}`);
    const landed = await run(red, ["land"]);
    expect(landed.result, landed.err).toBe("merged");
    return m.at.tip();
  };
  return {
    older: () => m.run(red),
    later: () => other.run(next),
    laterTree: other.tree,
    olderLands: () => land(m.tree, m.run, "older.txt"),
    laterLands: () => land(other.tree, other.run, "later.txt"),
    /** Main is tested as it is now. */
    tested: (what?: Red[]) => {
      runs.unshift({
        id: (runs[0]?.id ?? RUN) + 1,
        sha: m.at.tip(),
        ...(what !== undefined && { red: what }),
      });
      says();
    },
  };
}

/** Moves the time at which the repair in `tree` began to wait back by some minutes. */
function waitedLonger(tree: string, minutes: number): void {
  const file = join(
    git(tree, "rev-parse", "--absolute-git-dir"),
    "ofs-mend.json",
  );
  const state = z
    .looseObject({ since: z.looseObject({ at: z.string() }) })
    .parse(JSON.parse(readFileSync(file, "utf8")));
  const at = new Date(Date.parse(state.since.at) - minutes * 60_000);
  const since = { ...state.since, at: at.toISOString() };
  writeFileSync(file, JSON.stringify({ ...state, since }));
}

describe("two repairs of one failed test", BESIDE, () => {
  it("AC1, AC2, AC6: the second waits for the first, and ends as mended when main passes with its change", async ({
    m,
  }) => {
    const two = twoReds(m, [TAB], [TAB]);
    expect((await two.older()).result).toBe("fix");
    const cutFrom = git(two.laterTree, "rev-parse", "HEAD");
    const waits = await two.later();
    expect(waits.code, waits.err).toBe(75);
    expect(waits.result).toBeUndefined();
    expect(waits.waiting).toContain(`waits for the repair ${TASK}`);
    expect(waits.waiting).toContain(TAB_NAME);
    // The first goes on when it is run again, and its landing alone does not end the wait.
    expect((await two.older()).result).toBe("fix");
    const commit = await two.olderLands();
    expect((await two.later()).code).toBe(75);

    two.tested();
    const ended = await two.later();
    expect(ended.result, ended.err).toBe("green");
    expect(ended.reason).toContain("mended without a change of its own");
    expect(ended.reason).toContain(TASK);
    expect(ended.waited).toEqual([
      { task: TASK, how: `whose repair landed as ${commit.slice(0, 12)}` },
    ]);
    expect(git(two.laterTree, "rev-parse", "HEAD")).toBe(cutFrom);
    expect((await two.older()).result).toBe("helped");
  });

  it.for<[string, string]>([
    ["failed", "which failed"],
    ["cancelled", "which was cancelled"],
  ])(
    "AC3, AC6: the second mends it when the first one is %s",
    async ([status, how], { m }) => {
      const two = twoReds(m, [TAB], [TAB]);
      await two.older();
      expect((await two.later()).code).toBe(75);
      m.tasks({ [TASK]: status, [LATER]: "running" });
      const ran = await two.later();
      expect(ran.result, ran.err).toBe("fix");
      expect(ran.facts?.failures).toMatchObject([{ name: TAB_NAME }]);
      expect(ran.reason).toContain(`waited for ${TASK}, ${how}`);
      expect(ran.waited).toEqual([{ task: TASK, how }]);
    },
  );

  it("AC6: goes on by itself after two hours of waiting, and says so", async ({
    m,
  }) => {
    const two = twoReds(m, [TAB], [TAB]);
    await two.older();
    expect((await two.later()).code).toBe(75);
    waitedLonger(two.laterTree, 119);
    expect((await two.later()).code).toBe(75);
    waitedLonger(two.laterTree, 1);
    const ran = await two.later();
    expect(ran.result, ran.err).toBe("fix");
    expect(ran.waited).toEqual([
      {
        task: TASK,
        how: "which had not mended it when this one had waited for 2 hours",
      },
    ]);
    // A run after a stop goes on too, and does not wait anew.
    expect((await two.later()).result).toBe("fix");
  });

  it("AC5: a repair that landed without helping waits for two hours at most too, also after a stop", async ({
    m,
  }) => {
    const two = twoReds(m, [TAB], [TAB]);
    await two.older();
    await two.later();
    await two.olderLands();
    two.tested([TAB]);
    expect((await two.older()).code).toBe(75);
    waitedLonger(m.tree, 120);
    expect((await two.older()).result).toBe("again");
    expect((await two.older()).result).toBe("again");
  });

  it("waits for main to be tested with the repair of a task that has ended since", async ({
    m,
  }) => {
    const two = twoReds(m, [TAB], [TAB]);
    await two.older();
    await two.olderLands();
    m.tasks({ [TASK]: "cancelled", [LATER]: "running" });
    const waits = await two.later();
    expect(waits.code, waits.err).toBe(75);
    expect(waits.waiting).toContain(`of ${TASK} helped`);
    two.tested([TAB]);
    expect((await two.later()).result).toBe("fix");
  });

  it("AC3: goes on when the first landed without helping, and then the first waits for it", async ({
    m,
  }) => {
    const two = twoReds(m, [TAB], [TAB]);
    await two.older();
    await two.later();
    await two.olderLands();
    two.tested([TAB]);
    expect((await two.later()).code).toBe(75);
    const first = await two.older();
    expect(first.code, first.err).toBe(75);
    expect(first.waiting).toContain(`waits for the repair ${LATER}`);
    const second = await two.later();
    expect(second.result, second.err).toBe("fix");
    expect(second.reason).toContain("landed and did not mend it all");
    // Only one of them works, however often they look.
    expect((await two.older()).code).toBe(75);

    await two.laterLands();
    two.tested();
    expect((await two.later()).result).toBe("helped");
    const ended = await two.older();
    expect(ended.result, ended.err).toBe("helped");
    expect(ended.reason).toContain(`waited for ${LATER}`);
  });

  it("mends all of its failed tests itself when the other names only some of them", async ({
    m,
  }) => {
    const two = twoReds(m, [TAB], [TAB, CARD]);
    await two.older();
    const ran = await two.later();
    expect(ran.result, ran.err).toBe("fix");
    expect(ran.facts?.failures.map(({ name }) => name).toSorted()).toEqual([
      TAB_NAME,
      CARD_NAME,
    ]);
    expect(ran.waited).toBeUndefined();
    // Its own repair has to mend both, whatever the other does.
    await two.laterLands();
    two.tested([TAB]);
    const again = await two.later();
    expect(again.code, again.err).toBe(75);
    m.tasks({ [TASK]: "failed", [LATER]: "running" });
    expect((await two.later()).result).toBe("again");
  });

  it("waits for one that names more than its own", async ({ m }) => {
    const two = twoReds(m, [CARD, TAB], [TAB]);
    await two.older();
    expect((await two.later()).waiting).toContain(TASK);
  });
});

describe("which of two repairs goes first", BESIDE, () => {
  it("AC5: exactly one goes on when both look at once", async ({ m }) => {
    const two = twoReds(m, [TAB], [TAB]);
    const both = await Promise.all([two.later(), two.older()]);
    for (const { code, err } of both) expect([0, 75], err).toContain(code);
    const last = [await two.older(), await two.later()];
    expect(last.map(({ result }) => result ?? "waits").toSorted()).toEqual([
      "fix",
      "waits",
    ]);
  });

  it("AC5: the older one is first, also while what failed still runs once more for it", async ({
    m,
  }) => {
    const red = m.land("Greet louder", { "greet.txt": "HI\n" });
    const next = m.land("Add a file", { "other.txt": "o\n" });
    const main = (attempt: number): MadeRun[] => [
      { id: RUN + 1, sha: next, red: [TAB], attempt: 2 },
      { id: RUN, sha: red, red: [TAB], attempt },
      { id: RUN - 1, sha: m.green },
    ];
    m.gh.script(forge({ main: main(1) }));
    m.tasks({ [TASK]: "waiting_retry", [LATER]: "running" });
    const later = m.beside(LATER, RUN + 1);
    expect((await m.run(red)).waiting).toContain("runs once more");
    expect((await later.run(next)).waiting).toContain(TASK);
    m.gh.script(forge({ main: main(2) }));
    expect((await m.run(red)).result).toBe("fix");
    expect((await later.run(next)).code).toBe(75);
  });

  it("does not count a repair of another test, or one that is no task of this factory", async ({
    m,
  }) => {
    const two = twoReds(m, [CARD], [TAB]);
    await two.older();
    expect((await two.later()).result).toBe("fix");
    const third = m.beside("t-third1", RUN + 1);
    m.tasks({ "t-third1": "running" });
    expect((await third.run(m.at.tip())).result).toBe("fix");
  });
});
