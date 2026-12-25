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
  ownCommits,
  type PushedCommits,
} from "../exec/intervention-noticed.js";
import { isPlainRef, repositoryAt } from "../registry/git-files.js";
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
 * so a merge of the target counts as one commit and not as everything the target got. Those that
 * are the task's `own` are left out. Undefined when there is none, and when git could not say.
 */
async function commitsSince(
  git: Git,
  tip: string,
  known: readonly string[],
  own: (commit: string) => boolean = () => false,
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
  const found = read.stdout
    .split("\n")
    .map((line) => line.split("\0"))
    .filter(([commit = ""]) => SHA.test(commit) && !own(commit));
  const [commit, author = "", title = ""] = found[0] ?? [];
  return commit === undefined
    ? undefined
    : { commit, commits: found.length, title, author };
}

/** What a fetch of the target brought: its head, and the head of the task's branch if asked for. */
interface Fetched {
  target: string;
  /** The task's branch on the remote; undefined when it was not fetched or is not there. */
  branch: string | undefined;
}

/**
 * Why a fetch brought nothing: how git ended (null: killed), that it named no commit, or that the
 * base is no branch name.
 */
type NotFetched = { code: number | null } | "no-commit" | "no-branch";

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
  // The base is given to git as a refspec: one that is no branch name (a `:` would name a local
  // ref for the fetch to write, for one) is never fetched. git is asked about a name that is not
  // a plain one.
  const ref = `refs/heads/${at.base}`;
  const valid =
    isPlainRef(ref) || (await git(["check-ref-format", ref])).code === 0;
  if (!valid || at.base.startsWith("-")) return "no-branch";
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
 * What the task's branch on the remote is compared with: the commit the runtime pushed last, and
 * before its first push the one the branch was cut from.
 */
function pushedLast(events: readonly OfsEvent[]): string | undefined {
  const last = events.findLast((e) => e.type === "deliver.pushed");
  if (last) return last.payload.commit;
  const prepared = events.findLast((e) => e.type === "workspace.prepared");
  return prepared?.payload.baseCommit ?? undefined;
}

/** What git writes in a reflog when `HEAD` moved to a commit that was there, and made none. */
const MOVED_TO =
  /^(?:(?:reset|checkout|clone|branch): |(?:merge|pull)\b.*: Fast-forward$|(?:rebase|pull)\b.*\((?:start|finish|abort)\))/;

/**
 * The commits made in the worktree at `dir`: a worker's own, which it may have pushed by itself.
 * Read from the reflog of the worktree's `HEAD`, a file; undefined when there is none to read.
 */
function madeIn(dir: string): string[] | undefined {
  const repo = repositoryAt(dir);
  if (repo === undefined || repo === "none") return undefined;
  try {
    // A line: the old commit, the new one, who and when, a tab, what git did.
    const log = readFileSync(join(repo.gitDir, "logs", "HEAD"), "utf8");
    return log.split("\n").flatMap((line) => {
      const did = line.slice(line.indexOf("\t") + 1);
      return MOVED_TO.test(did) ? [] : line.split(" ").slice(1, 2);
    });
  } catch {
    return undefined;
  }
}

/** A look at the head the task's branch has, or had, on the remote. */
interface RemoteLook {
  /** The task's worktree. */
  dir: string;
  /** That head, in full or as git abbreviates it; undefined when it was not read. */
  tip: string | undefined;
  /** The head of the pull request's target, when this look fetched it. */
  target?: string;
  events: readonly OfsEvent[];
}

/**
 * The event of a push somebody made to the task's branch on the remote: its head there is neither
 * a commit the log names as the task's own nor one made in the worktree. Whether a worker has taken
 * it into the branch here since makes no difference. What is told is what came after the
 * runtime's last push. Where the worktree cannot say what was made in it nothing is, since a
 * worker's commit is never to be taken for somebody else's.
 */
export async function remotePush(
  git: Git,
  { dir, tip, target, events }: RemoteLook,
): Promise<NewEvent[]> {
  const last = pushedLast(events);
  if (tip === undefined || last === undefined) return [];
  const noticed = noticedCommits(events);
  const named = [...noticed, ...ownCommits(events)];
  if (named.some((commit) => commit.startsWith(tip))) return [];
  const made = madeIn(dir);
  if (made === undefined || made.some((commit) => commit.startsWith(tip)))
    return [];
  const known = [last, ...noticed];
  if (target !== undefined) known.push(target);
  const own = new Set([...named, ...made]);
  const found = await commitsSince(git, tip, known, (c) => own.has(c));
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
  const look = { dir: at.dir, events };
  if (!stopped(pushed)) {
    const git = reading(gitPath, run, at.dir);
    noticed.push(...(await remotePush(git, { ...look, tip: pushed.before })));
    return pushed;
  }
  if (pushed.problem.cause !== "remote-moved") return pushed;
  const safe = await safeGitIn({ gitPath, run }, at.dir);
  if ("refused" in safe) return pushed;
  const heads = await fetchHeads(safe.git, at.dir, at);
  if (heads === "no-branch" || heads === "no-commit" || "code" in heads)
    return pushed;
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
