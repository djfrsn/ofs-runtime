/**
 * The state of the working tree a factory is read from, as a task records it (414): the
 * commit and branch checked out, how far behind its upstream it is as last fetched, and whether
 * the factory's folder has uncommitted changes. Reads only; no optional lock is taken, so the
 * user's index is not written.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { git } from "./git.js";
import { readRef, repositoryAt } from "./git-files.js";

/** One git read that may fail: its trimmed output, or undefined. */
async function maybe(
  cwd: string,
  args: readonly string[],
): Promise<string | undefined> {
  const result = await git(cwd, args, 60_000, {
    GIT_OPTIONAL_LOCKS: "0",
  }).catch(() => undefined);
  return result?.code === 0 ? result.stdout.trim() : undefined;
}

/** The upstream of the branch checked out and how many commits behind it HEAD is. */
async function upstreamState(
  path: string,
): Promise<{ upstream: string; behind: number } | undefined> {
  const upstream = await maybe(path, [
    "rev-parse",
    "--abbrev-ref",
    "--symbolic-full-name",
    "@{upstream}",
  ]);
  if (upstream === undefined || upstream === "") return undefined;
  const behind = await maybe(path, [
    "rev-list",
    "--count",
    "HEAD..@{upstream}",
  ]);
  return behind === undefined
    ? undefined
    : { upstream, behind: Number(behind) };
}

/** The branch checked out, as git shortens its name. */
function branchName(path: string): Promise<string | undefined> {
  return maybe(path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
}

/**
 * Whether git shortens `refs/heads/<branch>` to `branch`. It writes `heads/<branch>` when a tag
 * or another ref it looks for first has the same name, which `git status` does not.
 */
function shortensPlainly(path: string, branch: string): boolean {
  const repo = repositoryAt(path);
  if (repo === undefined || repo === "none") return false;
  const tag = readRef(path, `refs/tags/${branch}`);
  return (
    tag !== undefined &&
    tag.id === undefined &&
    [repo.gitDir, repo.commonDir, join(repo.commonDir, "refs")].every(
      (dir) => !existsSync(join(dir, branch)),
    )
  );
}

/** The whole record from one `git status`; undefined when it fails. */
async function recordAtOnce(
  path: string,
): Promise<FactorySourceRecord | undefined> {
  const out = await maybe(path, [
    "status",
    "--porcelain=v2",
    "--branch",
    "--ahead-behind",
    "-z",
    "--untracked-files=normal",
    "--",
    ".",
  ]);
  if (out === undefined) return undefined;
  const lines = out.split("\0").filter((line) => line !== "");
  const header = (name: string): string | undefined => {
    const start = `# branch.${name} `;
    return lines.find((l) => l.startsWith(start))?.slice(start.length);
  };
  const record: FactorySourceRecord = { source: "worktree" };
  const commit = header("oid");
  if (commit !== undefined && commit !== "(initial)") record.commit = commit;
  const head = header("head");
  if (head !== undefined && head !== "(detached)") {
    const branch = shortensPlainly(path, head) ? head : await branchName(path);
    if (branch !== undefined && branch !== "") record.checkedOut = branch;
  }
  // `branch.ab` is left out when the upstream has no commit here, and so is the upstream then.
  const upstream = header("upstream");
  const behind = / -(\d+)$/.exec(header("ab") ?? "")?.[1];
  if (record.commit !== undefined && upstream !== undefined && behind) {
    record.upstream = upstream;
    record.behind = Number(behind);
  }
  record.dirty = lines.some((line) => !line.startsWith("# "));
  return record;
}

/**
 * The working tree's record. A folder outside git records only the source; a repository with no
 * commit yet records the branch and the uncommitted changes, and no commit.
 */
export async function worktreeRecord(
  path: string,
): Promise<FactorySourceRecord> {
  const record: FactorySourceRecord = { source: "worktree" };
  if (repositoryAt(path) === "none") return record;
  const whole = await recordAtOnce(path);
  if (whole !== undefined) return whole;
  // That call failed: outside a work tree, a git without one of its options, or a repository it
  // cannot read whole. Each part is asked for by itself, and what git can still say is recorded.
  if ((await maybe(path, ["rev-parse", "--is-inside-work-tree"])) !== "true")
    return record;
  const commit = await maybe(path, [
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD",
  ]);
  if (commit !== undefined && commit !== "") record.commit = commit;
  const branch = await branchName(path);
  if (branch !== undefined && branch !== "") record.checkedOut = branch;
  const upstream =
    record.commit === undefined ? undefined : await upstreamState(path);
  if (upstream !== undefined) {
    record.upstream = upstream.upstream;
    record.behind = upstream.behind;
  }
  const status = await maybe(path, [
    "status",
    "--porcelain",
    "--untracked-files=normal",
    "--",
    ".",
  ]);
  if (status !== undefined) record.dirty = status !== "";
  return record;
}
