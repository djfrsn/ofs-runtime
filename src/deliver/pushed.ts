/**
 * Commits on a task's branch that neither a stage of the task nor the runtime made, as git holds
 * them (docs/delivery.md, "What the runtime notices"). Git is asked about commits only when a tip
 * of the branch is one the task's log does not name.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import type { NewEvent, OfsEvent } from "../exec/events.js";
import {
  noticedCommits,
  pushNoticed,
  runtimeCommits,
  type PushedCommits,
} from "../exec/intervention-noticed.js";
import { repositoryAt } from "../registry/git-files.js";
import { programPath, TOOL_ENV } from "./programs.js";
import { pushTaskBranch } from "./push.js";
import { revParse, safeGitIn, SHA, type Git } from "./sync-git.js";
import {
  stopped,
  toolRunner,
  type DeliveryTarget,
  type RunTool,
} from "./target.js";

/**
 * The first-parent commits `tip` holds that none of `known` and no remote's default branch does,
 * so a merge of the target counts as one commit and not as everything the target got. Undefined
 * when there is none, and when git could not say.
 */
async function commitsSince(
  git: Git,
  tip: string,
  known: readonly string[],
): Promise<PushedCommits | undefined> {
  const read = await git([
    "rev-list",
    "--first-parent",
    // A commit a look noticed long ago may be gone from this checkout.
    "--ignore-missing",
    "--no-commit-header",
    "--format=%H%x00%an%x00%s",
    tip,
    "--not",
    "--glob=refs/remotes/*/HEAD",
    ...known,
  ]);
  if (read.code !== 0) return undefined;
  const lines = read.stdout.split("\n").filter((line) => line !== "");
  const [commit = "", author = "", title = ""] = (lines[0] ?? "").split("\0");
  return SHA.test(commit)
    ? { commit, commits: lines.length, title, author }
    : undefined;
}

/** What a fetch of the target brought: its head, and the head of the task's branch if asked for. */
interface Fetched {
  target: string;
  /** The task's branch on the remote; undefined when it was not fetched or is not there. */
  branch: string | undefined;
}

/** Why a fetch brought nothing: how git ended (null: killed), or that it named no commit. */
type NotFetched = { code: number | null } | "no-commit";

/**
 * Fetches `base` and, in the same fetch, the task's own `branch` when one is given: one process
 * and one connection for both. Only when that fails is `base` fetched alone, since a branch that
 * is gone from the remote (deleted after a merge) fails the fetch of both. No ref of the checkout
 * is written; the heads are read from this worktree's own `FETCH_HEAD`.
 */
export async function fetchHeads(
  git: Git,
  dir: string,
  at: { remote: string; base: string; branch: string | undefined },
): Promise<Fetched | NotFetched> {
  const fetch = (branches: readonly string[]) =>
    git([
      "fetch",
      // No remote-tracking branch of the checkout is updated: the worktrees share them, and
      // the sync reads the target from this worktree's own FETCH_HEAD alone.
      "--refmap=",
      "--no-tags",
      "--no-recurse-submodules",
      "--quiet",
      at.remote,
      ...branches.map((name) => `refs/heads/${name}`),
    ]);
  if (at.branch !== undefined && at.branch !== at.base) {
    const both = await fetch([at.base, at.branch]);
    if (both.code === 0) return bothHeads(git, dir);
    // Killed at its time limit: another fetch would only wait as long again.
    if (both.code === null) return { code: null };
  }
  const alone = await fetch([at.base]);
  if (alone.code !== 0) return { code: alone.code };
  const target = await revParse(git, "FETCH_HEAD^{commit}");
  return target === undefined ? "no-commit" : { target, branch: undefined };
}

/** The two heads of a fetch of the base and the task's branch: one process, as for one head. */
async function bothHeads(
  git: Git,
  dir: string,
): Promise<Fetched | "no-commit"> {
  const read = await git([
    "rev-parse",
    // `FETCH_HEAD` names the first branch asked for: the base.
    "FETCH_HEAD^{commit}",
    "--git-path",
    "FETCH_HEAD",
  ]);
  const [target = "", file = ""] = read.stdout.split(/\r?\n/);
  if (read.code !== 0 || !SHA.test(target)) return "no-commit";
  return { target, branch: secondHead(resolve(dir, file)) };
}

/** The commit on the second line of a `FETCH_HEAD`: git writes a line for each branch, in order. */
function secondHead(file: string): string | undefined {
  try {
    const line = readFileSync(file, "utf8").split("\n")[1] ?? "";
    const commit = line.split("\t")[0] ?? "";
    return SHA.test(commit) ? commit : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The commit the runtime pushed last, when that is what the remote was left at: undefined before
 * the first push, and after a delivery that started and did not end with its push in the log, since
 * that one may have pushed as well.
 */
function pushedLast(events: readonly OfsEvent[]): string | undefined {
  const last = events.findLast(
    (e) => e.type === "deliver.started" || e.type === "deliver.pushed",
  );
  return last?.type === "deliver.pushed" ? last.payload.commit : undefined;
}

/** What git writes in a reflog when `HEAD` moved to a commit that was there, and made none. */
const MOVED_TO =
  /^(?:(?:reset|checkout|clone|branch): |(?:merge|pull) .*: Fast-forward$|(?:rebase|pull) .*\((?:start|finish|abort)\))/;

/**
 * Whether `tip` was made in the worktree at `dir`: a worker that pushed its own commit. Read from
 * the reflog of the worktree's `HEAD`, a file. When there is none to read the answer is yes, since
 * a worker's commit is never to be taken for somebody else's.
 */
function madeHere(dir: string, tip: string): boolean {
  const repo = repositoryAt(dir);
  if (repo === undefined || repo === "none") return true;
  try {
    // A line: the old commit, the new one, who and when, a tab, what git did.
    const log = readFileSync(join(repo.gitDir, "logs", "HEAD"), "utf8");
    return log.split("\n").some((line) => {
      const did = line.slice(line.indexOf("\t") + 1);
      return line.split(" ")[1]?.startsWith(tip) && !MOVED_TO.test(did);
    });
  } catch {
    return true;
  }
}

/** A look at the head the task's branch has, or had, on the remote. */
interface RemoteLook {
  /** The task's worktree. */
  dir: string;
  /** That head, in full or as git abbreviates it; undefined when it was not read. */
  tip: string | undefined;
  /** The commit of the task's branch here. */
  head: string;
  /** The head of the pull request's target, when this look fetched it. */
  target?: string;
  events: readonly OfsEvent[];
}

/**
 * The event of a push somebody made to the task's branch on the remote: its head there is no
 * commit the log names and none made in the worktree, and holds commits the branch here does
 * not. When the branch here holds
 * them all, a worker took them in: then they are what came after the runtime's own last push, and
 * nothing is said when that is not known.
 */
export async function remotePush(
  git: Git,
  { dir, tip, head, target, events }: RemoteLook,
): Promise<NewEvent[]> {
  if (tip === undefined || head.startsWith(tip)) return [];
  const noticed = noticedCommits(events);
  const known = [...noticed, ...runtimeCommits(events)];
  if (known.some((commit) => commit.startsWith(tip))) return [];
  if (madeHere(dir, tip)) return [];
  const others = target === undefined ? [...noticed] : [target, ...noticed];
  const last = pushedLast(events);
  const found =
    (await commitsSince(git, tip, [head, ...others])) ??
    (last && (await commitsSince(git, tip, [last, ...others])));
  return found ? [pushNoticed("remote", found)] : [];
}

/** `git` in `dir` for a read of commits, which runs no hook, filter or driver of a checkout. */
const reading =
  (gitPath: string, run: RunTool, dir: string): Git =>
  (args) =>
    run(gitPath, ["-C", dir, ...args], dir);

/**
 * The runtime's push, and what it shows of somebody else's, added to `noticed`: a push the remote
 * took says where the branch was there. One it refused because the branch there holds other
 * commits has them fetched to be named: that costs a fetch, and only on this way.
 */
export async function pushLooked(
  tools: { git: string; run: RunTool; noticed: NewEvent[] },
  at: DeliveryTarget,
  head: { commit: string; source: string },
  events: readonly OfsEvent[],
): ReturnType<typeof pushTaskBranch> {
  const { git: gitPath, run, noticed } = tools;
  const pushed = await pushTaskBranch(gitPath, at, run, head);
  const look = { dir: at.dir, head: head.commit, events };
  if (!stopped(pushed)) {
    const git = reading(gitPath, run, at.dir);
    noticed.push(...(await remotePush(git, { ...look, tip: pushed.before })));
    return pushed;
  }
  if (pushed.problem.cause !== "remote-moved") return pushed;
  const safe = await safeGitIn({ gitPath, run }, at.dir);
  if ("refused" in safe) return pushed;
  const heads = await fetchHeads(safe.git, at.dir, at);
  if (heads === "no-commit" || "code" in heads) return pushed;
  const { target, branch: tip } = heads;
  noticed.push(...(await remotePush(safe.git, { ...look, tip, target })));
  return pushed;
}

/**
 * The event of commits the task's branch got in its worktree between two runs of the task: from
 * `before`, where the last run left it, to `tip`.
 */
export async function worktreePush(
  commands: CommandEnvRule | undefined,
  dir: string,
  at: { before: string; tip: string; events: readonly OfsEvent[] },
): Promise<NewEvent[]> {
  const env = buildCommandEnv(commands, TOOL_ENV);
  const gitPath = programPath("git", env);
  const noticed = noticedCommits(at.events);
  if (gitPath === undefined || noticed.has(at.tip)) return [];
  const git = reading(gitPath, toolRunner(env), dir);
  const found = await commitsSince(git, at.tip, [at.before, ...noticed]);
  return found === undefined ? [] : [pushNoticed("worktree", found)];
}
