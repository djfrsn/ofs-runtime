/**
 * Which files the places of a review may name (`places.ts`): those of the task's repositories.
 * Apart from `places.ts`, which commands that run no git load for the shape of an answer.
 */
import { statSync } from "node:fs";
import { join, sep } from "node:path";
import type { PreparedWorkspace } from "../exec/workspace.js";
import { git, realPath } from "../registry/git.js";
import type { IsFile } from "./places.js";

/** The files git tracks in the work tree `root`; undefined when git cannot list them. */
async function trackedFiles(root: string): Promise<Set<string> | undefined> {
  try {
    const listed = await git(root, ["ls-files", "-z"]);
    return listed.code === 0 ? new Set(listed.stdout.split("\0")) : undefined;
  } catch {
    // No git, or a list over the limit of its output: the folder is looked at instead.
    return undefined;
  }
}

/** Whether `file` is a file in the folder `root`, and not one a link in it leads out to. */
function isFileIn(root: string, file: string): boolean {
  const path = realPath(join(root, file));
  try {
    return path.startsWith(realPath(root) + sep) && statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Which paths name a file of the task's repositories: one git tracks in a work tree of the task,
 * or, in a workspace without git, a file in its folder.
 */
export async function repositoryFiles(
  workspace: Pick<PreparedWorkspace, "cwd" | "git" | "repos">,
): Promise<IsFile> {
  const { cwd, git: one, repos = [] } = workspace;
  if (!one && repos.length === 0) return (file) => isFileIn(cwd, file);
  // With several repositories the agent works in the folder above their work trees.
  const roots = one ? [cwd] : repos.map((repo) => join(cwd, repo.dir));
  const trees = await Promise.all(
    roots.map(async (root) => ({ root, tracked: await trackedFiles(root) })),
  );
  return (file) =>
    trees.some(
      ({ root, tracked }) => tracked?.has(file) ?? isFileIn(root, file),
    );
}
