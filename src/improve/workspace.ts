/**
 * Where a proposal's session works: a worktree of the repository that holds the factory folder
 * on a new branch, or a copy of the folder when it is not in git (see `propose.ts`).
 */
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { git, gitOk, realPath, workTreeRoot } from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";
import type { ChangedPath } from "./loosen.js";
import type { Pattern } from "./patterns.js";
import { ImproveError } from "./record-write.js";
import type { ProposalRecord } from "./records.js";

/** Never run the person's git hooks. */
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];
/** Most event ids listed in a commit message. */
const MAX_IDS = 100;

const posix = (p: string) => p.split(sep).join("/");

/** Files of a folder, factory-relative with `/`, without `.git` and `node_modules`, at most `limit`. */
export function listFiles(root: string, limit = 300): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).toSorted()) {
      if (out.length >= limit) return;
      if (name === ".git" || name === "node_modules") continue;
      const full = join(dir, name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) walk(full);
      else out.push(posix(relative(root, full)));
    }
  };
  walk(root);
  return out;
}

/** Paths whose content differs between two folders (added, changed or removed). */
function diffFolders(a: string, b: string): string[] {
  const fa = new Set(listFiles(a, Number.MAX_SAFE_INTEGER));
  const fb = new Set(listFiles(b, Number.MAX_SAFE_INTEGER));
  const out: string[] = [];
  for (const p of new Set([...fa, ...fb])) {
    if (!fa.has(p) || !fb.has(p)) out.push(p);
    else if (!readFileSync(join(a, p)).equals(readFileSync(join(b, p))))
      out.push(p);
  }
  return out.toSorted();
}

export interface Workspace {
  mode: "git" | "patch";
  /** Where the agent works: the factory folder in the worktree, or the copy. */
  factoryDir: string;
  changed(): Promise<ChangedPath[]>;
  /** Records the change (one commit, or a patch file); returns what to put in the record. */
  finish(
    id: string,
    pattern: Pattern,
  ): Promise<Pick<ProposalRecord, "git" | "patch">>;
  /** Removes the worktree and branch (or the copies) after a refusal. */
  discard(): Promise<void>;
  record(): Pick<ProposalRecord, "git" | "patch">;
}

/** The commit message of a proposal: ids and counts only, never text from the log. */
export function commitMessage(
  id: string,
  pattern: Pick<Pattern, "id" | "count" | "taskIds" | "eventIds">,
): string {
  const events = pattern.eventIds.slice(0, MAX_IDS);
  const more = pattern.eventIds.length - events.length;
  return [
    `ofs improve: proposal ${id} (pattern ${pattern.id})`,
    "",
    `Signals: ${pattern.count} from ${pattern.taskIds.length} tasks`,
    `Tasks: ${pattern.taskIds.join(", ")}`,
    `Events: ${events.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    "",
  ].join("\n");
}

async function gitWorkspace(
  repo: string,
  factoryRel: string,
  dir: string,
  id: string,
): Promise<Workspace> {
  const base = (await gitOk(repo, ["rev-parse", "HEAD"])).trim();
  const branch = `ofs/improve-${id}`;
  if (
    (
      await git(repo, [
        "rev-parse",
        "--verify",
        "--quiet",
        `refs/heads/${branch}`,
      ])
    ).code === 0
  ) {
    throw new ImproveError(
      `branch ${branch} already exists in ${repo}; delete it or dismiss the proposal first`,
    );
  }
  const worktree = join(dir, "worktree");
  mkdirSync(dir, { recursive: true });
  const added = await git(repo, [
    ...NO_HOOKS,
    "worktree",
    "add",
    "-q",
    "-b",
    branch,
    worktree,
    base,
  ]);
  if (added.code !== 0)
    throw new ImproveError(
      `could not add a worktree for the proposal: ${added.stderr.trim().split("\n").slice(-2).join(" ")}`,
    );
  const factoryDir = factoryRel === "" ? worktree : join(worktree, factoryRel);
  const info = (commit?: string): Pick<ProposalRecord, "git"> => {
    const gitInfo: NonNullable<ProposalRecord["git"]> = {
      repository: repo,
      factoryDir: factoryRel,
      branch,
      base,
      worktree,
      proposedFactory: factoryDir,
    };
    if (commit !== undefined) gitInfo.commit = commit;
    return { git: gitInfo };
  };
  return {
    mode: "git",
    factoryDir,
    async changed() {
      // Against the base: the working tree (and any commit the agent made), plus untracked files.
      const tracked = (
        await gitOk(worktree, ["diff", "--name-only", "-z", base])
      ).split("\0");
      const untracked = (
        await gitOk(worktree, [
          "ls-files",
          "--others",
          "--exclude-standard",
          "-z",
        ])
      ).split("\0");
      const all = [
        ...new Set([...tracked, ...untracked].filter((p) => p !== "")),
      ].toSorted();
      return all.map((p) => {
        if (factoryRel === "") return { path: p, outside: false };
        return p.startsWith(`${factoryRel}/`)
          ? { path: p.slice(factoryRel.length + 1), outside: false }
          : { path: p, outside: true };
      });
    },
    async finish(pid, pattern) {
      // One commit on the base, whatever the agent did with git: its tree is the final tree.
      await gitOk(worktree, ["reset", "-q", "--soft", base]);
      await gitOk(worktree, ["add", "-A"]);
      if ((await git(worktree, ["diff", "--cached", "--quiet"])).code === 0)
        throw new ImproveError(
          "the change is empty for git (only ignored files changed)",
        );
      const identity: string[] = [];
      const name = (await git(worktree, ["config", "user.name"])).stdout.trim();
      const email = (
        await git(worktree, ["config", "user.email"])
      ).stdout.trim();
      if (name === "" || email === "")
        identity.push(
          "-c",
          `user.name=${FALLBACK_IDENTITY.name}`,
          "-c",
          `user.email=${FALLBACK_IDENTITY.email}`,
        );
      const committed = await git(worktree, [
        ...NO_HOOKS,
        ...identity,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        commitMessage(pid, pattern),
      ]);
      if (committed.code !== 0)
        throw new ImproveError(
          `could not commit the proposal: ${committed.stderr.trim().split("\n").slice(-2).join(" ")}`,
        );
      const commit = (await gitOk(worktree, ["rev-parse", "HEAD"])).trim();
      return info(commit);
    },
    async discard() {
      await git(repo, ["worktree", "remove", "--force", worktree]);
      await git(repo, ["branch", "-D", branch]);
      rmSync(worktree, { recursive: true, force: true });
    },
    record: () => info(),
  };
}

/** Whether a path copied into a patch workspace is outside `.git` and `node_modules`. */
const notGitOrModules = (src: string) =>
  !src.split(sep).some((part) => part === ".git" || part === "node_modules");

function patchWorkspace(root: string, dir: string): Workspace {
  const base = join(dir, "base");
  const copy = join(dir, "factory");
  const file = join(dir, "proposal.patch");
  mkdirSync(dir, { recursive: true });
  cpSync(root, base, { recursive: true, filter: notGitOrModules });
  cpSync(root, copy, { recursive: true, filter: notGitOrModules });
  return {
    mode: "patch",
    factoryDir: copy,
    async changed() {
      return diffFolders(base, copy).map((path) => ({ path, outside: false }));
    },
    async finish() {
      const diff = await git(dir, [
        "diff",
        "--no-index",
        "--binary",
        "--no-prefix",
        "base",
        "factory",
      ]);
      if (diff.code !== 1)
        throw new ImproveError(
          `could not write the patch: ${diff.stderr.trim() || `git diff exit ${diff.code}`}`,
        );
      // `base/x` -> `a/x`, `factory/x` -> `b/x`: the patch applies with `git apply` (or `patch -p1`) in the factory folder.
      const text = diff.stdout
        .split("\n")
        .map((line) =>
          line.startsWith("diff --git ")
            ? line.replace(
                /^diff --git base\/(.*) factory\/(.*)$/,
                "diff --git a/$1 b/$2",
              )
            : line.startsWith("--- base/")
              ? `--- a/${line.slice("--- base/".length)}`
              : line.startsWith("+++ factory/")
                ? `+++ b/${line.slice("+++ factory/".length)}`
                : line,
        )
        .join("\n");
      writeFileSync(file, text);
      rmSync(base, { recursive: true, force: true });
      return { patch: { file, copy } };
    },
    async discard() {
      rmSync(base, { recursive: true, force: true });
      rmSync(copy, { recursive: true, force: true });
    },
    record: () => ({ patch: { file, copy } }),
  };
}

/** The workspace: a worktree when factory.yaml is tracked in the repository's HEAD, else a copy. */
export async function openWorkspace(
  factoryRoot: string,
  dir: string,
  id: string,
): Promise<Workspace> {
  const root = realPath(factoryRoot);
  const repo = await workTreeRoot(root);
  if (repo !== undefined) {
    const rel = posix(relative(repo, root));
    const tracked = await git(repo, [
      "cat-file",
      "-e",
      `HEAD:${rel === "" ? "" : `${rel}/`}factory.yaml`,
    ]);
    if (tracked.code === 0) return gitWorkspace(repo, rel, dir, id);
  }
  return patchWorkspace(root, dir);
}
