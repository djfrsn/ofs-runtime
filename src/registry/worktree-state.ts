/**
 * The state of the working tree a factory is read from, as a task records it (D-ref-1): the
 * commit and branch checked out, how far behind its upstream it is as last fetched, and whether
 * the factory's folder has uncommitted changes. Reads only; no optional lock is taken, so the
 * user's index is not written.
 */
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { git } from "./git.js";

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

/**
 * The working tree's record. A folder outside git records only the source; a repository with no
 * commit yet records the branch and the uncommitted changes, and no commit.
 */
export async function worktreeRecord(
  path: string,
): Promise<FactorySourceRecord> {
  const record: FactorySourceRecord = { source: "worktree" };
  if ((await maybe(path, ["rev-parse", "--is-inside-work-tree"])) !== "true")
    return record;
  const commit = await maybe(path, [
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD",
  ]);
  if (commit !== undefined && commit !== "") record.commit = commit;
  const branch = await maybe(path, [
    "symbolic-ref",
    "--quiet",
    "--short",
    "HEAD",
  ]);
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
