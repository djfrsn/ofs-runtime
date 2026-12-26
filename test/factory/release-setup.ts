/**
 * Real repositories for the tests of `factory/release/`: a bare remote that holds the release v0.3.0,
 * and a checkout whose worktree stands where the stage before the release puts it. The files with the
 * version are this repository's own, so a line of them that is written another way fails here.
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLACES,
  type PlanReader,
  release,
} from "../../factory/release/release.mjs";
import { readLanded } from "../../src/ui/server/plans/landed.js";
import { readPlans } from "../../src/ui/server/plans/read.js";
import { planViews } from "../../src/ui/server/plans/view.js";
import { git } from "../helpers/delivery.js";
import { commitAgain, putOn } from "../helpers/repo-again.js";
import {
  copyCheckout,
  copyRemote,
  copyRepo,
} from "../helpers/repo-template.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = join(ROOT, "factory/release/release.mjs");
const GITHUB = "https://github.com/example/demo-app.git";

/** The reader of the plan files from its sources. The script itself uses the built one. */
const reader: PlanReader = { readPlans, readLanded, planViews };

export const VERSION_FILES = Object.fromEntries(
  PLACES.map(([file]) => [file, readFileSync(join(ROOT, file), "utf8")]),
);

/** `script`: the release that `start` and `run` start. */
export function releaseRepos(dir: string, script = SCRIPT) {
  const remote = copyRemote(join(dir, "remote.git"), VERSION_FILES);
  const work = copyCheckout(join(dir, "work"), VERSION_FILES, remote);
  git(work, "config", "user.name", "ofs-test");
  git(work, "config", "user.email", "ofs-test@example.invalid");
  const other = copyCheckout(join(dir, "other"), VERSION_FILES, remote);
  git(other, "tag", "-a", "v0.3.0", "-m", "made by hand");
  git(other, "push", "-q", "origin", "v0.3.0");

  /** Somebody's change lands on main; its commit. */
  const land = (message: string, files?: Record<string, string>): string => {
    commitAgain(other, files ?? { "log.txt": `${message}\n` }, message);
    return putOn(remote, other);
  };
  let written = 0;
  /** The plan files are what `files` says, on a branch that shares no commit with main. */
  const plan = (files: Record<string, string>): void => {
    written += 1;
    const named = Object.entries(files).map(([name, text]) => [
      `plans/${name}`,
      text,
    ]);
    const made = copyRepo(
      join(dir, `plans-${written}`),
      Object.fromEntries(named),
    );
    git(made, "push", "-q", "--force", remote, "main:plans");
  };
  /** Puts the worktree on a commit, as the stage `tested` does. */
  const on = (commit: string): void => {
    git(work, "fetch", "-q", "origin", "main");
    git(work, "reset", "-q", "--hard", commit);
  };
  return {
    remote,
    work,
    land,
    plan,
    on,
    /** The release of a commit, as the stage makes it. */
    release: (commit: string, number?: string) => {
      on(commit);
      return release(work, {
        reader,
        ...(number !== undefined && { number }),
      });
    },
    /** The script as the program the stage runs, with what stops it. */
    start: (env: NodeJS.ProcessEnv) =>
      spawn(process.execPath, [script], {
        cwd: work,
        env: { ...process.env, ...env },
        stdio: "ignore",
      }),
    run: (env: NodeJS.ProcessEnv = {}, ...args: string[]) => {
      const ran = spawnSync(process.execPath, [script, ...args], {
        cwd: work,
        env: { ...process.env, ...env },
        encoding: "utf8",
      });
      return { code: ran.status, out: ran.stdout, err: ran.stderr };
    },
    /** The remote's address is one of GitHub, and git still finds the local one behind it. */
    onGitHub: () => {
      git(work, "config", "remote.origin.url", GITHUB);
      git(work, "config", `url.${remote}.insteadOf`, GITHUB);
    },
    tags: () => git(remote, "tag", "--sort=v:refname").split("\n"),
    /** The text of a tag, without its first line. */
    notes: (tag: string) =>
      git(remote, "tag", "-l", "--format=%(contents:body)", tag),
    parent: (tag: string) => git(remote, "rev-parse", `${tag}^{commit}^`),
  };
}
