/**
 * The git side of `ofs meets` (`meets.ts`): a task's work as one commit, what it has not committed
 * included, made without writing anything where the task works.
 *
 * Every object git makes here goes to a scratch folder, which reads the repository's own objects
 * as an alternate store, and what is not committed is read through a copy of the worktree's index.
 * So the repository gets no object, no ref moves, and the worktree's index is only read
 * (886).
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { programPath, tail, TOOL_ENV } from "../deliver/programs.js";
import { type Git, safeGitIn, SHA } from "../deliver/sync-git.js";
import { toolRunner } from "../deliver/target.js";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import { gitDirOf } from "../registry/git-files.js";
import {
  commonDirOf,
  realPath,
  refId,
  UNTRANSLATED,
  workTreeRoot,
} from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";

/** How long one git command may take. */
const TIMEOUT_MS = 30_000;
/** How often a busy worktree is looked at, or a git that failed is asked, and the time between. */
const LOOKS = 5;
const PAUSE_MS = 200;

/** Why a task cannot be compared, in words for its line. */
export class Unavailable extends Error {}

/** The files git leaves in a worktree's own folder while a command that needs a person is open. */
const UNDER_WAY = [
  ["MERGE_HEAD", "a merge"],
  ["CHERRY_PICK_HEAD", "a cherry-pick"],
  ["REVERT_HEAD", "a revert"],
  ["rebase-merge", "a rebase"],
  ["rebase-apply", "a rebase"],
] as const;
const LOCKS = ["index.lock", "HEAD.lock"];

/** A folder of a list git reads, quoted, since it may hold the character that parts the list. */
const quoted = (path: string) => `"${path.replaceAll(/["\\]/g, "\\$&")}"`;

/** The folder every object and index of one run is written to, removed when it ends. */
export class Scratch {
  private readonly dir = mkdtempSync(join(tmpdir(), "ofs-meets-"));
  private readonly rule: CommandEnvRule;
  private indexes = 0;
  private readonly remove = () => {
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 });
  };

  constructor(rule: CommandEnvRule) {
    this.rule = rule;
    mkdirSync(join(this.dir, "objects"));
    // Ctrl-C ends the process without the caller's `finally`.
    process.once("exit", this.remove);
  }

  close(): void {
    process.off("exit", this.remove);
    this.remove();
  }

  /** A path for a copy of an index. */
  index(): string {
    this.indexes += 1;
    return join(this.dir, `index-${this.indexes}`);
  }

  /**
   * `git` in `dir`, a folder of the repository whose shared git directory is `commonDir`, as the
   * target sync runs it: no hook, and no merge driver or filter that the checkout's own
   * configuration names. In a partial clone no missing object is fetched.
   */
  async git(dir: string, commonDir: string, index?: string): Promise<Git> {
    const env = buildCommandEnv(this.rule, {
      ...TOOL_ENV,
      ...UNTRANSLATED,
      GIT_NO_LAZY_FETCH: "1",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_OBJECT_DIRECTORY: join(this.dir, "objects"),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: quoted(join(commonDir, "objects")),
      GIT_INDEX_FILE: index,
      GIT_AUTHOR_NAME: FALLBACK_IDENTITY.name,
      GIT_AUTHOR_EMAIL: FALLBACK_IDENTITY.email,
      GIT_COMMITTER_NAME: FALLBACK_IDENTITY.name,
      GIT_COMMITTER_EMAIL: FALLBACK_IDENTITY.email,
    });
    const gitPath = programPath("git", env);
    if (gitPath === undefined) throw new Unavailable("git is not on the PATH");
    const run = toolRunner(env, TIMEOUT_MS);
    const safe = await safeGitIn({ gitPath, run }, dir);
    if ("refused" in safe) throw new Unavailable(safe.refused);
    return safe.git;
  }
}

/** The output of a git command that has to succeed. */
async function output(
  git: Git,
  what: string,
  args: readonly string[],
): Promise<string> {
  const done = await git(args);
  if (done.code === 0) return done.stdout.trim();
  throw new Unavailable(`${what}: ${tail(done.stderr)}`);
}

/** Writes the commit of `tree` on `parent` and returns its id. */
export function commitOf(
  git: Git,
  tree: string,
  parent: string,
): Promise<string> {
  return output(git, "git could not write a commit", [
    "commit-tree",
    tree,
    "-p",
    parent,
    "-m",
    "ofs meets",
  ]);
}

/**
 * The newest commit two commits share; undefined when they share none, which git says with exit
 * code 1 and no message. A git that failed has not said so: it is asked again for about a second
 * (D-meets-history-1).
 */
export async function parted(
  git: Git,
  one: string,
  other: string,
): Promise<string | undefined> {
  for (let looks = 1; ; looks += 1) {
    const { code, stdout, stderr } = await git(["merge-base", one, other]);
    const sha = stdout.trim();
    if (code === 0 && SHA.test(sha)) return sha;
    const said = tail(stderr);
    if (code === 1 && said === "") return undefined;
    if (looks === LOOKS)
      throw new Unavailable(
        `git could not say which commit it shares with its target (exit code ${code ?? "none"}): ${said}`,
      );
    await sleep(PAUSE_MS);
  }
}

/** The commit a name a person typed stands for in the repository of `git`. */
export async function namedCommit(
  git: Git,
  name: string,
): Promise<string | undefined> {
  const found = await git([
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${name}^{commit}`,
  ]);
  const sha = found.stdout.trim();
  return found.code === 0 && SHA.test(sha) ? sha : undefined;
}

/** The repository a task's worktree is in: its own git directory and the shared one. */
export interface WorktreeDirs {
  dir: string;
  gitDir: string;
  commonDir: string;
}

/** Where a task's worktree keeps its repository; throws `Unavailable` for one that is not there. */
export async function worktreeDirs(dir: string): Promise<WorktreeDirs> {
  if (!existsSync(dir)) throw new Unavailable("its workspace is gone");
  // Without its `.git` the folder may be inside another repository, which is none of the task's.
  const top = await workTreeRoot(dir);
  const gitDir = gitDirOf(join(dir, ".git"));
  const commonDir = commonDirOf(dir);
  if (top !== realPath(dir) || gitDir === undefined || commonDir === undefined)
    throw new Unavailable("its workspace is broken: it is no git worktree");
  return { dir, gitDir, commonDir };
}

/** What git is in the middle of in a worktree, in words. */
function busyWith({ gitDir }: WorktreeDirs): string | undefined {
  const has = (name: string) => existsSync(join(gitDir, name));
  const lock = LOCKS.find(has);
  if (lock !== undefined)
    return `a git command is at work in it, or one that was killed left its ${lock}`;
  const open = UNDER_WAY.find(([file]) => has(file));
  return open && `it is in the middle of ${open[1]}`;
}

/**
 * Copies a worktree's index. The copy is given the time of the original, in whole seconds: git
 * reads a file again whose own time is not older than the index's, and a newer copy would hide a
 * change made in the moment the index was written.
 */
function copyIndex({ gitDir }: WorktreeDirs, to: string): void {
  const from = join(gitDir, "index");
  const written = statSync(from, { throwIfNoEntry: false });
  if (written === undefined)
    throw new Unavailable("its workspace is broken: it has no index");
  copyFileSync(from, to);
  const seconds = Math.floor(written.mtimeMs / 1000);
  utimesSync(to, seconds, seconds);
}

/** A task's work in one repository, as a commit. */
export interface Work {
  commit: string;
  /** Whether it holds something the task has not committed. */
  uncommitted: boolean;
}

/** One look at a worktree: its work, or why it was not still enough to read. */
async function look(
  scratch: Scratch,
  at: WorktreeDirs,
): Promise<{ work: Work } | { busy: string }> {
  const busy = busyWith(at);
  if (busy !== undefined) return { busy };
  const head = await refId(at.dir, "HEAD");
  if (head === undefined)
    throw new Unavailable("its workspace is broken: its HEAD names no commit");
  const index = scratch.index();
  copyIndex(at, index);
  const git = await scratch.git(at.dir, at.commonDir, index);
  const unread = "its files could not be read";
  // `core.splitIndex` would write a part of the copy beside the worktree's own index.
  const added = await git([
    "-c",
    "core.splitIndex=false",
    "-c",
    "core.safecrlf=false",
    "add",
    "--all",
  ]);
  if (added.code === null)
    throw new Unavailable(`${unread} in ${TIMEOUT_MS / 1000} seconds`);
  // A file that goes while git reads the folder ends the command: the next look may find it still.
  if (added.code !== 0) return { busy: `${unread}: ${tail(added.stderr)}` };
  const tree = await output(git, unread, ["write-tree"]);
  const committed = await output(git, "its commits could not be read", [
    "rev-parse",
    "--verify",
    `${head}^{tree}`,
  ]);
  // The agent committed or merged meanwhile: the files are not those of the commit read before.
  if ((await refId(at.dir, "HEAD")) !== head)
    return { busy: "its commits change while it is read" };
  const since = busyWith(at);
  if (since !== undefined) return { busy: since };
  const uncommitted = tree !== committed;
  const commit = uncommitted ? await commitOf(git, tree, head) : head;
  return { work: { commit, uncommitted } };
}

/** A task's work in a worktree. One that is busy is looked at again for about a second. */
export async function workIn(
  scratch: Scratch,
  at: WorktreeDirs,
): Promise<Work> {
  for (let looks = 1; ; looks += 1) {
    const found = await look(scratch, at);
    if ("work" in found) return found.work;
    if (looks === LOOKS) throw new Unavailable(found.busy);
    await sleep(PAUSE_MS);
  }
}
