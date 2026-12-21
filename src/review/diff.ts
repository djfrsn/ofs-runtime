/**
 * The diff of a task under review: `git diff <base> <head>` per git worktree of the task, where
 * `base` is the commit the task branch started from and `head` is the worktree's HEAD. Only
 * committed work is in it (the runtime commits each leaf stage's work, unless the factory sets
 * `x-ofs.defaults.commit: off`).
 *
 * Once a delivery synced the branch with its target (`x-ofs.deliver.sync`), `base` is the merge
 * base of that target and the head (`ownChangeBase`, decision 409): the target's commits a
 * merge brought in are not the task's change, and neither the reviewer nor the risk rules read
 * them as such.
 */
import { taskWorkspacePath, type FactoryPaths } from "../exec/home.js";
import type { WorkspacePreparedPayload } from "../exec/events.js";
import { ownChangeBase } from "../exec/task-base.js";
import type { PreparedWorkspace } from "../exec/workspace.js";
import { git } from "../registry/git.js";
import { loggedWorktrees } from "../registry/manifest.js";
import type { ChangedFile, DiffStats } from "./risk.js";

interface RepoDiff {
  /** `owner/name` of the repository, or null for a single workspace without a manifest. */
  repository: string | null;
  base: string;
  head: string;
  text: string;
  files: ChangedFile[];
}

export interface TaskDiff {
  available: boolean;
  /** Why no diff is available. */
  reason?: string;
  repos: RepoDiff[];
}

/** Paths as written (no octal quoting); `-c` goes before the subcommand. */
const CONFIG = ["-c", "core.quotepath=off"];
const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-renames"];

/** Parses `git diff --numstat` output (binary files count as 0 lines). */
export function parseNumstat(text: string): ChangedFile[] {
  const out: ChangedFile[] = [];
  for (const line of text.split("\n")) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m) continue;
    out.push({
      path: m[3] as string,
      added: m[1] === "-" ? 0 : Number(m[1]),
      removed: m[2] === "-" ? 0 : Number(m[2]),
    });
  }
  return out;
}

/** `git diff base head` in `cwd`: the patch and the changed files, of `paths` only when given. */
export async function gitDiff(
  cwd: string,
  base: string,
  head: string,
  paths: readonly string[] = [],
): Promise<{ text: string; files: ChangedFile[] }> {
  const only =
    paths.length > 0 ? ["--", ...paths.map((p) => `:(literal)${p}`)] : [];
  // Git prints numstat, one blank line, then the patch. Paths containing newlines
  // are quoted by Git, so the first blank line cannot be inside a numstat row.
  const args = [...CONFIG, "diff", ...DIFF_FLAGS];
  try {
    const combined = await git(cwd, [
      ...args,
      "--numstat",
      "--patch",
      base,
      head,
      ...only,
    ]);
    if (combined.code !== 0)
      throw new Error(
        `git diff ${base.slice(0, 12)} ${head.slice(0, 12)} failed: ${combined.stderr.trim()}`,
      );
    const out = combined.stdout;
    if (out === "") return { text: "", files: [] };
    const end = out.indexOf("\n\n");
    if (end >= 0)
      return {
        text: out.slice(end + 2),
        files: parseNumstat(out.slice(0, end)),
      };
  } catch (error) {
    // Each output previously had its own buffer. Preserve those limits for large diffs.
    if (
      !(
        error instanceof Error &&
        "code" in error &&
        error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
      )
    )
      throw error;
  }
  const patch = await git(cwd, [...args, base, head, ...only]);
  if (patch.code !== 0)
    throw new Error(
      `git diff ${base.slice(0, 12)} ${head.slice(0, 12)} failed: ${patch.stderr.trim()}`,
    );
  const numstat = await git(cwd, [
    ...CONFIG,
    "diff",
    "--numstat",
    "--no-renames",
    base,
    head,
    ...only,
  ]);
  if (numstat.code !== 0)
    throw new Error(`git diff --numstat failed: ${numstat.stderr.trim()}`);
  return { text: patch.stdout, files: parseNumstat(numstat.stdout) };
}

async function headOf(cwd: string): Promise<string | undefined> {
  const r = await git(cwd, ["rev-parse", "HEAD"]);
  const sha = r.stdout.trim();
  return r.code === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : undefined;
}

/**
 * The task's diff. The bases come from the task's `workspace.prepared` event (`record`), never
 * from the manifest (decision 235): per worktree the log lists, or for a workspace that is
 * one git work tree without a manifest. Throws when the manifest is missing or disagrees with the
 * log (decision 236), so the risk tier is never computed on a diff the agent chose.
 *
 * `synced` is the target the task's log says it last synced with (`syncedTarget`), also from the
 * log: each base is moved to the merge base of it and the head, when that is ahead of the base.
 */
export async function taskDiff(
  workspace: PreparedWorkspace,
  paths: FactoryPaths,
  taskId: string,
  record: WorkspacePreparedPayload | undefined,
  synced?: string,
): Promise<TaskDiff> {
  const logged = loggedWorktrees(taskWorkspacePath(paths, taskId), record);
  if (logged.length === 0 && workspace.git && record?.baseCommit) {
    const head = await headOf(workspace.cwd);
    if (!head)
      return {
        available: false,
        reason: "the task workspace has no HEAD commit",
        repos: [],
      };
    const base = await ownChangeBase(workspace.cwd, record.baseCommit, synced);
    return {
      available: true,
      repos: [
        {
          repository: null,
          base,
          head,
          ...(await gitDiff(workspace.cwd, base, head)),
        },
      ],
    };
  }
  // A logged worktree that is gone or has no HEAD is an error: dropping it would shrink the diff
  // the risk tier sees (decision 236).
  const gone = logged.find((w) => !w.present);
  if (gone !== undefined)
    throw new Error(
      `the worktree of ${gone.repository} at ${gone.path} is gone, so the task's diff cannot be computed`,
    );
  const worktrees = logged;
  if (worktrees.length === 0)
    return {
      available: false,
      reason: "the task has no git worktree (a plain folder workspace)",
      repos: [],
    };
  const repos: RepoDiff[] = [];
  for (const wt of worktrees) {
    const head = await headOf(wt.path);
    if (!head)
      throw new Error(
        `the worktree of ${wt.repository} at ${wt.path} has no HEAD commit, so the task's diff cannot be computed`,
      );
    const base = await ownChangeBase(wt.path, wt.baseCommit, synced);
    repos.push({
      repository: wt.repository,
      base,
      head,
      ...(await gitDiff(wt.path, base, head)),
    });
  }
  return { available: true, repos };
}

/** Changed files of every repository, for the risk rules. Paths are relative to each repository root. */
export function diffStats(diff: TaskDiff): DiffStats {
  return {
    available: diff.available,
    files: diff.repos.flatMap((r) => r.files),
  };
}

export interface RenderedDiff {
  text: string;
  truncated: boolean;
  /** Size of the full diff in bytes. */
  bytes: number;
}

/**
 * The diff as review prompt text, at most `maxBytes` bytes of patch. When cut, the text says so
 * and lists every changed file, so the reviewer knows what it did not see.
 */
export function renderDiff(diff: TaskDiff, maxBytes: number): RenderedDiff {
  if (!diff.available)
    return {
      text: `No diff is available: ${diff.reason ?? "unknown reason"}.`,
      truncated: false,
      bytes: 0,
    };
  const several = diff.repos.length > 1;
  const parts = diff.repos.map((r) => {
    const title =
      several || r.repository
        ? `Repository ${r.repository ?? "(task workspace)"}: `
        : "";
    return {
      header: `${title}git diff ${r.base.slice(0, 12)}..${r.head.slice(0, 12)}`,
      patch: r.text,
      files: r.files,
    };
  });
  const total = parts.reduce((n, p) => n + Buffer.byteLength(p.patch), 0);
  if (total === 0)
    return {
      text: "The diff is empty: the task changed no committed file.",
      truncated: false,
      bytes: 0,
    };
  let budget = maxBytes;
  let truncated = false;
  const lines: string[] = [];
  for (const p of parts) {
    lines.push(p.header);
    let patch = p.patch;
    if (Buffer.byteLength(patch) > budget) {
      truncated = true;
      patch = Buffer.from(patch)
        .subarray(0, Math.max(0, budget))
        .toString("utf8")
        .replace(/�$/, "");
      // End on a whole line.
      const cut = patch.lastIndexOf("\n");
      patch = cut >= 0 ? patch.slice(0, cut + 1) : "";
    }
    budget -= Buffer.byteLength(patch);
    lines.push("```diff", patch.trimEnd(), "```");
  }
  if (truncated) {
    lines.push(
      "",
      `**The diff was truncated**: it has ${total} bytes and only the first ${maxBytes} are shown. Changed files (added/removed lines):`,
      ...parts.flatMap((p) =>
        p.files.map((f) => `- ${f.path} (+${f.added} -${f.removed})`),
      ),
      "Read the files in the workspace for the parts not shown.",
    );
  }
  return { text: lines.join("\n"), truncated, bytes: total };
}
