/**
 * The workspace manifest of a git worktree task: `.ofs-workspace.json` in the task's workspace
 * folder. The git worktree provider writes it and reads it back to reuse a task's worktrees. The
 * agent can write it too, so what counts as the change of a task is taken from the task's log, and
 * the manifest must agree with the log (decisions 235, 236).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { PreparedRepo, WorkspacePreparedPayload } from "../exec/events.js";

/**
 * File in the task folder that records each worktree, its branch and the user's checkout, so a
 * resumed task reuses them. It also holds each base commit, but an agent can write the file: the
 * base that counts is the one in the task's log (decision 235), and the file must agree.
 */
const WORKSPACE_MANIFEST = ".ofs-workspace.json";

export interface ManifestEntry {
  repo: string;
  dir: string;
  branch: string;
  baseCommit: string;
  /** The user's checkout the worktree belongs to (absent in manifests of older versions). */
  checkout?: string | undefined;
}

export interface Manifest {
  repos: ManifestEntry[];
}

/** The manifest as read back from disk; keys this version does not know are kept. */
const manifestSchema = z.looseObject({
  repos: z.array(
    z.looseObject({
      repo: z.string(),
      dir: z.string(),
      branch: z.string(),
      baseCommit: z.string(),
      checkout: z.string().optional(),
    }),
  ),
});

export class WorkspaceError extends Error {}

/** One worktree of a task as its log records it, checked against the manifest. */
export interface LoggedWorktree {
  repository: string;
  /** Absolute path of the worktree (it may have been removed by `ofs clean`). */
  path: string;
  present: boolean;
  /** From the log, never from the manifest. */
  baseCommit: string;
}

/**
 * The worktrees of a task from its `workspace.prepared` event (decision 235). The manifest
 * must exist, be readable and agree with the log on each worktree's folder and base, or this
 * throws a `WorkspaceError` that names the task folder (decision 236). A task whose log
 * lists no worktree needs no manifest.
 */
export function loggedWorktrees(
  taskDir: string,
  record: WorkspacePreparedPayload | undefined,
): LoggedWorktree[] {
  if (record === undefined)
    throw new WorkspaceError(
      `the log of the task in ${taskDir} holds no workspace.prepared event, so its base commits are not known; run the task once to log them`,
    );
  if (record.repos.length === 0) return [];
  checkManifest(taskDir, record.repos);
  return record.repos.map((r) => {
    const path = join(taskDir, r.dir);
    return {
      repository: r.repository,
      path,
      present: existsSync(path),
      baseCommit: r.baseCommit,
    };
  });
}

const short = (sha: string): string => sha.slice(0, 12);

/**
 * Reads the manifest of a task whose log lists `logged`, and throws when it is missing,
 * unreadable, or disagrees with the log about a worktree's folder or base commit.
 */
export function checkManifest(
  dir: string,
  logged: readonly PreparedRepo[],
): Manifest {
  const file = join(dir, WORKSPACE_MANIFEST);
  if (!existsSync(file))
    throw new WorkspaceError(
      `the workspace manifest ${file} is missing, but the task's log lists ${logged.length === 1 ? "a git worktree" : `${logged.length} git worktrees`} in ${dir}. Something removed it after the runtime wrote it; restore it or cancel the task`,
    );
  let manifest: Manifest;
  try {
    manifest = manifestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    throw new WorkspaceError(
      `the workspace manifest ${file} of the task in ${dir} cannot be read as a workspace manifest; restore it or cancel the task`,
    );
  }
  for (const r of logged) {
    const entry = manifest.repos.find((e) => e.repo === r.repository);
    if (entry === undefined)
      throw new WorkspaceError(
        `the workspace manifest ${file} has no entry for ${r.repository}, which the task's log lists; restore it or cancel the task`,
      );
    if (entry.baseCommit !== r.baseCommit)
      throw new WorkspaceError(
        `the workspace manifest ${file} disagrees with the task's log: it gives base commit ${short(entry.baseCommit)} for ${r.repository}, the log ${short(r.baseCommit)}. The log is what counts; restore the file or cancel the task`,
      );
    if (entry.dir !== r.dir)
      throw new WorkspaceError(
        `the workspace manifest ${file} disagrees with the task's log: it puts ${r.repository} in folder ${entry.dir}, the log in ${r.dir}. Restore the file or cancel the task`,
      );
  }
  return manifest;
}

/** The manifest for `prepare` and the listings: missing or unreadable reads as no worktree. */
export function readManifest(dir: string): Manifest {
  const file = join(dir, WORKSPACE_MANIFEST);
  if (!existsSync(file)) return { repos: [] };
  try {
    const parsed = manifestSchema.safeParse(
      JSON.parse(readFileSync(file, "utf8")),
    );
    return parsed.success ? parsed.data : { repos: [] };
  } catch {
    return { repos: [] };
  }
}

export function writeManifest(dir: string, manifest: Manifest): void {
  const file = join(dir, WORKSPACE_MANIFEST);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(manifest, null, 2) + "\n");
  renameSync(tmp, file);
}
