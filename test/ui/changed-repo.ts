/** A task with a real repository in the place of its worktree, for the tests of what it changed. */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { NewEvent } from "../../src/exec/events.js";
import { copyRepo } from "../helpers/repo-template.js";
import { gitIn } from "../runtime/helpers.js";
import { type PullHome, usePullHome } from "./pull-home.js";

export const REPOSITORY = "example-org/storefront";

/** A binary file of a size. */
export const bytes = (size: number) => Buffer.alloc(size, "\0SECRET");

/** Files by their paths; null takes one away. */
type Files = Record<string, string | Buffer | null>;

/** Puts the files in place and commits them. */
export function commit(repo: string, files: Files): string {
  for (const [path, content] of Object.entries(files)) {
    const file = join(repo, path);
    if (content === null) rmSync(file);
    else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }
  gitIn(repo, "add", "-A");
  gitIn(repo, "commit", "-q", "-m", "a change");
  return gitIn(repo, "rev-parse", "HEAD");
}

export const prepared = (baseCommit: string): NewEvent => ({
  type: "workspace.prepared",
  payload: {
    baseCommit,
    repos: [
      {
        repository: REPOSITORY,
        dir: "storefront",
        branch: "ofs/x",
        baseCommit,
      },
    ],
    from: "prepare",
  },
});

export const committed = (sha: string): NewEvent => ({
  type: "workspace.committed",
  payload: {
    visit: 1,
    repository: REPOSITORY,
    dir: "storefront",
    commit: sha,
    paths: [],
    pathCount: 1,
  },
});

interface Changed {
  home: PullHome;
  repo: string;
  base: string;
  head: string;
}

/** Homes for the tests of a file, and tasks in them that changed something. */
export function useChangedRepo() {
  const pullHome = usePullHome();
  /** A task whose worktree held `before` and holds `after`, committed as the runtime commits it. */
  async function changed(before: Files, after: Files): Promise<Changed> {
    const home = await pullHome([], []);
    const repo = join(home.workspace, "storefront");
    mkdirSync(home.workspace, { recursive: true });
    copyRepo(repo, { "README.md": "# storefront\n" });
    const base = commit(repo, { "first.txt": "first\n", ...before });
    const head = commit(repo, after);
    await home.write([prepared(base), committed(head)]);
    return { home, repo, base, head };
  }
  return { pullHome, changed };
}

export const pathOf = (
  home: PullHome,
  path: string,
  from = 0,
  repository = REPOSITORY,
) =>
  `/api/task/${home.task}/file-change?${new URLSearchParams({
    repository,
    path,
    from: String(from),
  })}`;
