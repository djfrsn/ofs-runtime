/**
 * Where a task's factory was read from (`task.created`'s `factorySource`, docs/config.md and
 * docs/execution.md, D-ref-1). Types and the one-line text every reader shows; no reading of git.
 */

/** The record of the source a task's factory was read from, as `task.created` holds it. */
export interface FactorySourceRecord {
  /** `worktree`: the files in the registered folder; `branch`: the files of a commit a branch named. */
  source: "worktree" | "branch";
  /** `branch`: the branch the machine config names (`origin/main`, `main`). */
  branch?: string;
  /**
   * `branch`: the commit the files were read from. `worktree`: the commit checked out in the
   * folder. Absent when the folder is not in a git repository (or has no commit yet).
   */
  commit?: string;
  /** `branch`: the fetch of a remote-tracking branch failed, and the commit already there was used. */
  fetchFailed?: string;
  /** `worktree`: the branch checked out; absent on a detached HEAD. */
  checkedOut?: string;
  /** `worktree`: the upstream of the branch checked out, when it has one. */
  upstream?: string;
  /** `worktree`: how many commits the checkout is behind its upstream, as last fetched. */
  behind?: number;
  /** `worktree`: whether the factory's folder had uncommitted changes (untracked files included). */
  dirty?: boolean;
}

const SHORT_COMMIT = 12;

function commitText(commit: string | undefined): string {
  return commit === undefined
    ? " (no commit yet)"
    : ` at ${commit.slice(0, SHORT_COMMIT)}`;
}

function worktreeText(r: FactorySourceRecord): string {
  // In a repository the record always says whether the folder had uncommitted changes.
  if (r.commit === undefined && r.dirty === undefined)
    return "the working tree (not in a git repository)";
  const parts = [
    `the working tree, ${r.checkedOut === undefined ? "detached" : `on ${r.checkedOut}`}${commitText(r.commit)}`,
  ];
  if (r.upstream !== undefined && r.behind !== undefined)
    parts.push(
      `${r.behind} commit${r.behind === 1 ? "" : "s"} behind ${r.upstream} as last fetched`,
    );
  else parts.push("no upstream");
  if (r.dirty !== undefined)
    parts.push(
      r.dirty
        ? "uncommitted changes in the factory's folder"
        : "no uncommitted changes in the factory's folder",
    );
  return parts.join(", ");
}

/** Where a task's factory was read from, in one line (`ofs show`). */
export function factorySourceText(
  record: FactorySourceRecord | undefined,
): string {
  if (record === undefined)
    return "not recorded (a task created before the source was recorded)";
  if (record.source === "worktree") return worktreeText(record);
  const fetch =
    record.fetchFailed === undefined
      ? ""
      : `; the fetch failed (${record.fetchFailed}), so the commit already there was used`;
  return `branch ${record.branch ?? "?"}${commitText(record.commit)}${fetch}`;
}
