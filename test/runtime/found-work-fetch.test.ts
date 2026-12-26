// @module-tag protection
/**
 * The runner fetches the target of a failed task that has commits (docs/cli.md, "Resolved by the
 * runtime"; 703), here from a bare repository on disk.
 */
import { existsSync } from "node:fs";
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

/** The checkout's remote-tracking branch, which only a fetch may move here. */
const tracked = (s: Failed) =>
  gitIn(s.checkout, "rev-parse", "refs/remotes/origin/main");

/**
 * Makes the bare repository `dir`, whose `main` has the work; the checkout's own has not, and
 * neither has its remote-tracking branch. The bare one takes the commit by itself: since git 2.56
 * a push from the checkout to the address of its remote moves the remote-tracking branch.
 */
function mergeOnRemote(s: Failed, dir: string): string {
  const start = gitIn(s.checkout, "rev-parse", "main");
  gitIn(s.checkout, "init", "-q", "--bare", "-b", "main", dir);
  const tip = squash(s);
  gitIn(dir, "fetch", "-q", s.checkout, "main:main");
  gitIn(s.checkout, "reset", "-q", "--hard", start);
  expect(tracked(s)).toBe(start);
  return tip;
}

/** Whether this git finds the hook `own` in the configuration of `dir` (git 2.54 does). */
function runsConfiguredHooks(dir: string): boolean {
  try {
    const hooks = gitIn(dir, "hook", "list", "reference-transaction");
    return hooks.split(/\s+/).includes("own");
  } catch {
    return false;
  }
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

describe("the fetch in a checkout whose own configuration an agent wrote", () => {
  /** A candidate, a command that leaves a file when it runs, and the file. */
  async function planted() {
    const s = await failedTask();
    work(s);
    fetchEvery(s, 5);
    const ran = join(temp("planted"), "ran");
    const path = ran.replaceAll("\\", "/");
    return { s, ran, command: `echo ran > '${path}'; false` };
  }

  it("does not run a planted remote.*.uploadpack", async () => {
    const { s, ran, command } = await planted();
    const remote = join(temp("remote"), "app.git");
    setRemote(s, remote);
    const tip = mergeOnRemote(s, remote);
    gitIn(s.checkout, "config", "remote.origin.uploadpack", `${command} #`);
    expect(await s.start()).toContain("(local) sets remote.*.uploadpack");
    expect(existsSync(ran)).toBe(false);
    expect(tracked(s)).not.toBe(tip);
    await expectUnresolved(s);
    // Without the runtime's care git runs it: the plant is a real one.
    expect(() => gitIn(s.checkout, "fetch", "-q", "origin")).toThrow();
    expect(existsSync(ran)).toBe(true);
  });

  it("does not run a planted hook of the configuration", async () => {
    const { s, ran } = await planted();
    const remote = join(temp("remote"), "app.git");
    setRemote(s, remote);
    const tip = mergeOnRemote(s, remote);
    const command = `echo ran > '${ran.replaceAll("\\", "/")}' #`;
    gitIn(s.checkout, "config", "hook.own.command", command);
    gitIn(s.checkout, "config", "hook.own.event", "reference-transaction");
    expect(await s.start()).toContain("(local) sets hook.*.command");
    expect(existsSync(ran)).toBe(false);
    expect(tracked(s)).not.toBe(tip);
    await expectUnresolved(s);
    // A git that knows such hooks runs it in a plain fetch: the plant is a real one.
    gitIn(s.checkout, "fetch", "-q", "origin");
    expect(existsSync(ran)).toBe(runsConfiguredHooks(s.checkout));
  });

  it("does not run a planted core.sshCommand, also from a file the checkout includes", async () => {
    const { s, ran, command } = await planted();
    setRemote(s, "git@example.invalid:acme-test/app.git");
    // The tests' home switches ssh off; here nothing but the refusal keeps the plant from running.
    gitIn(s.checkout, "config", "--global", "protocol.ssh.allow", "always");
    try {
      const more = join(s.checkout, ".git", "more");
      gitIn(
        s.checkout,
        "config",
        "-f",
        more,
        "core.sshCommand",
        `${command} #`,
      );
      gitIn(s.checkout, "config", "include.path", "more");
      expect(await s.start()).toContain("(local) sets core.sshcommand");
      expect(existsSync(ran)).toBe(false);
      expect(() => gitIn(s.checkout, "fetch", "-q", "origin")).toThrow();
      expect(existsSync(ran)).toBe(true);
    } finally {
      gitIn(s.checkout, "config", "--global", "protocol.ssh.allow", "never");
    }
  });

  it("uses no transport that is a command or a remote helper", async () => {
    const { s, ran } = await planted();
    // Also when the user's own configuration allows `ext::`.
    gitIn(s.checkout, "config", "--global", "protocol.ext.allow", "always");
    try {
      for (const url of [
        `ext::touch ${ran.replaceAll("\\", "/")}`,
        "helper::anything",
      ]) {
        setRemote(s, url);
        expect(await s.start()).toContain("a transport that is not allowed");
      }
      expect(existsSync(ran)).toBe(false);
    } finally {
      gitIn(s.checkout, "config", "--global", "protocol.ext.allow", "never");
    }
  });

  it("is refused for each setting that names a program, and says so once, of the fetch", async () => {
    const s = await failedTask();
    work(s);
    setRemote(s, join(temp("remote"), "app.git"));
    fetchEvery(s, 5);
    const settings = [
      ["credential.helper", "credential.helper"],
      [
        "credential.https://me:secret@example.invalid.helper",
        "credential.*.helper",
      ],
      ["core.askPass", "core.askpass"],
      ["core.gitProxy", "core.gitproxy"],
      ["core.alternateRefsCommand", "core.alternaterefscommand"],
      ["remote.origin.vcs", "remote.*.vcs"],
      ["protocol.allow", "protocol.allow"],
      ["protocol.ext.allow", "protocol.*.allow"],
      ["hook.own.event", "hook.*.event"],
      ["filter.own.smudge", "filter.*.smudge"],
    ] as const;
    // One that starts nothing: the first fetch below is made beside it.
    gitIn(s.checkout, "config", "protocol.version", "2");
    await withRunner(s, async ({ lines, launches, said, advance }) => {
      await said("not fetched from origin");
      const before = fetchesIn(launches()).length;
      expect(before).toBe(1);
      for (const [key, shown] of settings) {
        gitIn(s.checkout, "config", key, "always");
        advance(5);
        await said(`(local) sets ${shown}, with which a fetch could start`);
        gitIn(s.checkout, "config", "--unset", key);
      }
      gitIn(s.checkout, "config", "core.askPass", "always");
      const looks = launches().length;
      advance(5);
      await expect
        .poll(() => launches().length, { timeout: 20_000 })
        .toBeGreaterThan(looks);
      expect(fetchesIn(launches())).toHaveLength(before);
      const refusals = lines.filter((line) => line.includes("(local) sets"));
      expect(refusals).toHaveLength(settings.length);
      expect(refusals.join("\n")).not.toMatch(/secret|the sync/);
    });
  });
});
