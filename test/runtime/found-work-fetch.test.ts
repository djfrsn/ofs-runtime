/**
 * The runner fetches the target of a failed task that has commits (docs/cli.md, "Resolved by the
 * runtime"; D-found-work-5), here from a bare repository on disk.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import {
  expectUnresolved,
  type Failed,
  failedTask,
  resolutions,
  squash,
  temp,
  withRunner,
  work,
} from "./found-work-kit.js";
import { gitIn } from "./helpers.js";

/** Sets the minutes between two fetches of a target. */
const fetchEvery = (s: Failed, fetchMinutes: number, auto = true) =>
  updateConfig(s.env, (config) => {
    config.resolve = { auto, fetchMinutes };
  });

/** Windows finds the program as `git.EXE`, with the suffix as PATHEXT writes it. */
const fetchesIn = (launches: string[]) =>
  launches.filter((command) => /git(?:\.exe)? fetch\b/i.test(command));

/** Gives the checkout a remote at `url`, with `main` last fetched as it is now. */
function setRemote(s: Failed, url: string): void {
  gitIn(s.checkout, "remote", "set-url", "origin", url);
  gitIn(s.checkout, "update-ref", "refs/remotes/origin/main", "main");
}

/** Makes the bare repository `dir`, whose `main` has the work; the checkout's own has not. */
function mergeOnRemote(s: Failed, dir: string): string {
  const start = gitIn(s.checkout, "rev-parse", "main");
  gitIn(s.checkout, "init", "-q", "--bare", "-b", "main", dir);
  const tip = squash(s);
  gitIn(s.checkout, "push", "-q", dir, "main");
  gitIn(s.checkout, "reset", "-q", "--hard", start);
  return tip;
}

describe("resolve.fetchMinutes", () => {
  it("is 5 by default, is kept when the config is rewritten, and is a whole number from 0", () => {
    const env = { OFS_HOME: temp("home") };
    expect(readConfig(env).resolve).toEqual({ auto: true, fetchMinutes: 5 });
    const set = (minutes: number) =>
      updateConfig(env, (config) => {
        config.resolve.fetchMinutes = minutes;
      });
    set(0);
    updateConfig(env, () => undefined);
    expect(readConfig(env).resolve).toEqual({ auto: true, fetchMinutes: 0 });
    for (const wrong of [-1, 0.5])
      expect(() => set(wrong)).toThrow("resolve.fetchMinutes");
  });
});

describe("the fetch of a target branch", () => {
  it("finds work that was merged on the remote, also in a runner that drains", async () => {
    const s = await failedTask();
    work(s);
    const remote = join(temp("remote"), "app.git");
    setRemote(s, remote);
    const tip = mergeOnRemote(s, remote);
    await s.start();
    await expectUnresolved(s);
    fetchEvery(s, 5);
    await s.start();
    expect(await resolutions(s)).toMatchObject([{ commit: tip }]);
    // The person's own branch stays where it was.
    expect(gitIn(s.checkout, "rev-parse", "main")).not.toBe(tip);
  });

  it("that fails is said once, stops no pass and is tried again at the next interval", async () => {
    const s = await failedTask();
    work(s);
    const remote = join(temp("remote"), "app.git");
    setRemote(s, remote);
    fetchEvery(s, 5);
    await withRunner(s, async (runner) => {
      const { lines, launches, morePasses, said, advance } = runner;
      const fetches = () => fetchesIn(launches()).length;
      await said("not fetched from origin: there is no such remote");
      await morePasses();
      expect(fetches()).toBe(1);
      advance(5);
      await expect.poll(fetches, { timeout: 20_000 }).toBe(2);
      await morePasses();
      expect(fetches()).toBe(2);
      expect(lines.filter((l) => l.includes("not fetched"))).toHaveLength(1);

      const tip = mergeOnRemote(s, remote);
      advance(5);
      await said(
        `${s.taskId} resolved: its work is in main at ${tip.slice(0, 12)}`,
      );
      // No task is left that waits for the branch.
      advance(5);
      await morePasses();
      expect(fetches()).toBe(3);
    });
  });

  it("is not started without a task that has commits", async () => {
    const s = await failedTask();
    fetchEvery(s, 5);
    await withRunner(s, async ({ launches, morePasses }) => {
      await morePasses();
      expect(launches()).toEqual([]);
    });
  });

  it.each([
    ["an interval of 0", 0, true],
    ["resolve.auto off", 5, false],
  ])("is not started with %s", async (_what, minutes, auto) => {
    const s = await failedTask();
    work(s);
    fetchEvery(s, minutes, auto);
    await withRunner(s, async ({ launches, morePasses, advance }) => {
      await morePasses();
      advance(60);
      await morePasses();
      expect(fetchesIn(launches())).toEqual([]);
    });
  });
});
