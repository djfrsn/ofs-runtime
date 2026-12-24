/**
 * Which fetches of a target branch start, and what is said of one that fails (`target-fetch.ts`,
 * D-found-work-5). Git is played here; `found-work.test.ts` runs the real one in a runner.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TargetFetch } from "../../src/runtime/target-fetch.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";

const temp = useTemp();
const MINUTE = 60_000;

/** A fetcher whose git ends when the test says so, with what it was asked for. */
function fetcher() {
  const lines: string[] = [];
  const asked: string[] = [];
  const open: ((stderr: string | undefined) => void)[] = [];
  const stop = new AbortController();
  const fetches = new TargetFetch((line) => void lines.push(line), stop.signal);
  const look = (dir: string, branch: string, now: number) =>
    fetches.look(
      { dir, branch },
      {
        everyMs: 5 * MINUTE,
        now,
        ended: () => undefined,
        gitIn: () =>
          Promise.resolve({
            git: (args) => {
              asked.push(args.at(-1) ?? "");
              return new Promise((done) =>
                open.push((stderr) =>
                  done({
                    code: stderr === undefined ? 0 : 128,
                    stdout: "",
                    stderr: stderr ?? "",
                  }),
                ),
              );
            },
          }),
      },
    );
  /** Ends the fetch that runs: with git's words for why it failed, or well. */
  const end = async (stderr?: string) => {
    await expect.poll(() => open.length).toBe(1);
    open.pop()?.(stderr);
    await fetches.settle();
  };
  return { lines, asked, stop, look, end };
}

describe("the fetches of target branches", () => {
  it("run one at a time in a repository, whichever of its worktrees asks", async () => {
    const repo = makeRepo(join(temp("repo"), "app"), "unused");
    const worktree = join(temp("worktree"), "app");
    gitIn(repo, "worktree", "add", "-q", worktree);
    const { asked, look, end } = fetcher();
    look(repo, "main", 0);
    look(worktree, "main", 0);
    look(repo, "release", 0);
    await end();
    expect(asked).toEqual(["+refs/heads/main:refs/remotes/origin/main"]);
    // The other branch gets its turn, and the first one waits for its interval in both folders.
    look(repo, "main", 1);
    look(worktree, "main", 1);
    look(repo, "release", 1);
    await end();
    expect(asked.slice(1)).toEqual([
      "+refs/heads/release:refs/remotes/origin/release",
    ]);
    look(worktree, "main", 5 * MINUTE);
    await end();
    expect(asked).toHaveLength(3);
  });

  it("say each cause once until one succeeds, and never git's own words", async () => {
    const repo = makeRepo(join(temp("repo"), "app"), "unused");
    const { lines, stop, look, end } = fetcher();
    const unreachable =
      "fatal: unable to access 'https://me:secret@example.invalid/a.git/': Could not resolve host: example.invalid";
    const refused =
      "fatal: Authentication failed for 'https://example.invalid'";
    let now = 0;
    const next = async (stderr?: string) => {
      look(repo, "main", now);
      now += 5 * MINUTE;
      await end(stderr);
    };
    await next(unreachable);
    await next(refused);
    await next(unreachable);
    expect(lines).toEqual([
      expect.stringContaining("the remote cannot be reached"),
      expect.stringContaining("the remote did not accept the sign-in"),
    ]);
    expect(lines.join("\n")).not.toContain("secret");
    await next();
    await next(unreachable);
    expect(lines).toHaveLength(3);
    // One that the runner's stop ended is no failure.
    stop.abort();
    await next("fatal: the remote end hung up");
    expect(lines).toHaveLength(3);
  });
});
