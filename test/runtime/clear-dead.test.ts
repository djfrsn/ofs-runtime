/**
 * How often `clearDead` looks at a lock of a task's worktree before the task goes on
 * (D-lock-looks-1). The lock files are real and the processes made up, so each look is counted.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GitProcess } from "../../src/registry/git-holders.js";
import { clearDead, LOCK_TIMES } from "../../src/registry/git-locks.js";
import { makeRepo, useTemp } from "./helpers.js";
import {
  asking,
  FAST,
  HOUR,
  indexLock,
  leaveLock,
  NOBODY,
} from "./lock-kit.js";

const temp = useTemp();
const MINUTE = 60_000;
/** The first look and the four after it. */
const ALL_LOOKS = 5;

const worktree = () =>
  makeRepo(join(temp("repo"), "app"), "https://github.com/example/app.git");

/** A machine whose git processes are `looks[n]` at look n, and the last of them from then on. */
function machine(...looks: GitProcess[][]) {
  const asked = { gits: 0, openers: 0 };
  const holders = {
    gits: async () => {
      const now = looks[Math.min(asked.gits, looks.length - 1)];
      asked.gits += 1;
      return now;
    },
    openers: async (): Promise<number[]> => {
      asked.openers += 1;
      return [];
    },
  };
  return { asked, holders };
}

/** Times with which a single wait would outlast the test. */
const NO_WAIT = { ...FAST, pollMs: HOUR };

describe("the look at a worktree's locks before its task goes on", () => {
  it("is repeated while only a git without a folder keeps the lock", async () => {
    const dir = worktree();
    const file = leaveLock(indexLock(dir), MINUTE);
    const { asked, holders } = machine([{ pid: 7 }], []);
    const locks = asking({ holders });
    await clearDead(dir, locks);
    expect(locks.removed).toMatchObject([{ file, rule: "own" }]);
    expect(existsSync(file)).toBe(false);
    expect(asked.gits).toBe(2);
  });

  it.each(["not shown", "deleted"])(
    "ends after about a second when a git whose folder is %s stays",
    async (folder) => {
      const dir = worktree();
      const file = leaveLock(indexLock(dir), MINUTE);
      const cwd = join(temp("gone"), "deleted");
      const git = folder === "deleted" ? { pid: 7, cwd } : { pid: 7 };
      const { asked, holders } = machine([git]);
      const locks = asking({ holders });
      await clearDead(dir, locks);
      expect(asked.gits).toBe(ALL_LOOKS);
      expect((ALL_LOOKS - 1) * LOCK_TIMES.pollMs).toBe(1000);
      expect(existsSync(file)).toBe(true);
      expect(locks.removed).toEqual([]);
    },
  );

  it("does not wait longer for two locks than for one", async () => {
    const dir = worktree();
    const index = leaveLock(indexLock(dir), MINUTE);
    const head = leaveLock(join(dirname(index), "HEAD.lock"), MINUTE);
    const { asked, holders } = machine([{ pid: 7 }]);
    await clearDead(dir, asking({ holders }));
    // The second lock still gets its one look.
    expect(asked.gits).toBe(ALL_LOOKS + 1);
    expect(existsSync(index)).toBe(true);
    expect(existsSync(head)).toBe(true);
  });

  it("is the only one when a git in the worktree may hold the lock", async () => {
    const dir = worktree();
    const file = leaveLock(indexLock(dir), MINUTE);
    const { asked, holders } = machine([{ pid: 7 }, { pid: 8, cwd: dir }]);
    const locks = asking({ holders, times: NO_WAIT });
    await clearDead(dir, locks);
    expect(asked.gits).toBe(1);
    expect(existsSync(file)).toBe(true);
    expect(locks.removed).toEqual([]);
  });

  it("is the only one when the lock is too young", async () => {
    const dir = worktree();
    const file = leaveLock(indexLock(dir));
    const { holders } = machine([{ pid: 7 }]);
    const times = { ...NO_WAIT, ownQuietMs: HOUR };
    const locks = asking({ holders, times });
    await clearDead(dir, locks);
    expect(existsSync(file)).toBe(true);
    expect(locks.removed).toEqual([]);
  });

  it.each([
    ["a process has it open", { ...NOBODY, openers: async () => [42] }],
    [
      "a process has it open beside a git without a folder",
      { gits: async () => [{ pid: 7 }], openers: async () => [42] },
    ],
    [
      "the system does not show its processes",
      { ...NOBODY, gits: async () => undefined },
    ],
  ])("is the only one, and the lock stays, when %s", async (_, holders) => {
    const dir = worktree();
    const file = leaveLock(indexLock(dir), MINUTE);
    const locks = asking({ holders, times: NO_WAIT });
    await clearDead(dir, locks);
    expect(existsSync(file)).toBe(true);
    expect(locks.removed).toEqual([]);
  });

  it("asks nothing and does not wait without a lock file", async () => {
    const { asked, holders } = machine([{ pid: 7 }]);
    await clearDead(worktree(), asking({ holders, times: NO_WAIT }));
    expect(asked).toEqual({ gits: 0, openers: 0 });
  });

  it("stops being repeated when the run is stopped", async () => {
    const dir = worktree();
    const file = leaveLock(indexLock(dir), MINUTE);
    const stop = new AbortController();
    const gits = async () => {
      stop.abort();
      return [{ pid: 7 }];
    };
    const holders = { ...NOBODY, gits };
    const locks = asking({ holders, times: NO_WAIT, signal: stop.signal });
    await expect(clearDead(dir, locks)).rejects.toThrow(/abort/i);
    expect(existsSync(file)).toBe(true);
  });
});
