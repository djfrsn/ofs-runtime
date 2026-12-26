/**
 * The change of a finished task and a copy of its code for a scorer's judge (docs/measure.md,
 * "What the judge reads"). The commits come from the task's log: from where its branch began, as a
 * review measures it (`ownChangeBase`), to its last commit. The copy is plain files written out of
 * git's objects, with no link to the repository: nothing done in it reaches the repository or the
 * task's branch, and a scoring that is killed leaves no worktree registered there. What it leaves
 * is a folder, which the next scoring removes.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { syncedTarget } from "../deliver/state.js";
import type { OfsEvent, ScoredCode } from "../exec/events.js";
import { taskWorkspacePath, type FactoryPaths } from "../exec/home.js";
import { ownChangeBase } from "../exec/task-base.js";
import { workLog } from "../exec/rounds.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { describeError } from "../harness/errors.js";
import { git, refId } from "../registry/git.js";
import { gitDiff, renderDiff, type TaskDiff } from "../review/diff.js";
import { DEFAULT_MAX_DIFF_BYTES } from "../review/settings.js";
import { pidAlive } from "../runtime/machine.js";

/** One repository of a task: where git has its commits, and the first and last of them. */
interface TaskRepo {
  repository: string | null;
  /** Its folder in the task's workspace, and in the copy; empty when it is the workspace itself. */
  dir: string;
  /** A folder of the repository to run git in. */
  from: string;
  base: string;
  head: string;
}

/** Why a judge is not given the code: words for the score, never shown to the judge. */
class NoCode extends Error {}

export interface CodeInput {
  paths: FactoryPaths;
  taskId: string;
  events: readonly OfsEvent[];
  /** `owner/name` -> the checkout on this machine, for a task whose worktree was removed. */
  checkouts: Readonly<Record<string, string>>;
}

/** What a judge is given of the code. */
export interface JudgeCode {
  /** The part of the evidence about the change. */
  text: string;
  /** The copy the judge works in; absent when there is none. */
  cwd?: string;
  /** What the score records. */
  scored: ScoredCode;
  /** Removes the copy. */
  remove: () => void;
}

const COMMIT = /^[0-9a-f]{40,64}$/;

/** The commit the task's one worktree was on when its last stage ended, from the log. */
function lastHead(events: readonly OfsEvent[]): string | undefined {
  for (const e of events.toReversed()) {
    if (e.type === "workspace.committed") return e.payload.commit;
    if (e.type === "stage.ended" && e.payload.headCommit !== null)
      return e.payload.headCommit;
  }
  return undefined;
}

/** The last commit of one of several repositories: the tip of the task's branch, else the log's. */
async function lastOf(
  from: string,
  repo: { repository: string; branch: string },
  events: readonly OfsEvent[],
): Promise<string | undefined> {
  const tip = await refId(from, `refs/heads/${repo.branch}`);
  if (tip !== undefined) return tip;
  const made = events.findLast(
    (e) =>
      e.type === "workspace.committed" &&
      e.payload.repository === repo.repository,
  );
  return made?.type === "workspace.committed" ? made.payload.commit : undefined;
}

async function holds(from: string, commit: string): Promise<boolean> {
  const found = await git(from, ["cat-file", "-e", `${commit}^{commit}`]);
  return found.code === 0;
}

const GONE = "the task's commits are no longer in its repository";

/** The first of `places` that holds the repository's commits. */
async function located(
  places: readonly (string | undefined)[],
  repo: { repository: string | null; dir: string; baseCommit: string },
  headIn: (from: string) => Promise<string | undefined>,
  synced: string | undefined,
): Promise<TaskRepo> {
  for (const from of places) {
    if (from === undefined) continue;
    const head = await headIn(from);
    if (head === undefined || !COMMIT.test(head)) continue;
    if (!(await holds(from, head)) || !(await holds(from, repo.baseCommit)))
      continue;
    const base = await ownChangeBase(from, repo.baseCommit, synced, head);
    return { repository: repo.repository, dir: repo.dir, from, base, head };
  }
  throw new NoCode(GONE);
}

/** The task's repositories with their commits; throws `NoCode` when one of them is not to be had. */
async function taskRepos(input: CodeInput): Promise<TaskRepo[]> {
  const { checkouts } = input;
  // A task that was opened again after a landing: its newest change is the one there is to read.
  const events = workLog(input.events);
  const record = workspaceRecord(events);
  const workspace = taskWorkspacePath(input.paths, input.taskId);
  const synced = syncedTarget(events);
  const logged = record?.repos ?? [];
  if (logged.length === 0) {
    const baseCommit = record?.baseCommit;
    if (baseCommit === undefined || baseCommit === null)
      throw new NoCode("the task has no repository");
    const alone = { repository: null, dir: "", baseCommit };
    const head = async () => lastHead(events);
    return [await located([workspace], alone, head, synced)];
  }
  const out: TaskRepo[] = [];
  for (const repo of logged) {
    const bare = repo.repository.slice(repo.repository.indexOf(":") + 1);
    const checkout = checkouts[repo.repository] ?? checkouts[bare];
    const head = async (from: string) =>
      logged.length === 1 ? lastHead(events) : lastOf(from, repo, events);
    const places = [join(workspace, repo.dir), checkout];
    out.push(await located(places, repo, head, synced));
  }
  return out;
}

/** Whether the task changed something and a judge could still be given it. */
export async function changeCanBeRead(input: CodeInput): Promise<boolean> {
  try {
    const repos = await taskRepos(input);
    return repos.some(({ base, head }) => base !== head);
  } catch {
    // Whatever stands in the way: `openCode` gives a judge no code then either.
    return false;
  }
}

/** The change, cut as a review cuts it (`renderDiff` says what was cut). */
async function changeOf(repos: readonly TaskRepo[]): Promise<TaskDiff> {
  const diff: TaskDiff = { available: true, repos: [] };
  for (const { repository, from, base, head } of repos)
    diff.repos.push({
      repository,
      base,
      head,
      ...(await gitDiff(from, base, head)),
    });
  return diff;
}

/** Never the user's hooks, and nothing written beside the repository's own index. */
const QUIET = ["-c", "core.hooksPath=/dev/null", "-c", "core.splitIndex=false"];
/** Writing out a large repository takes longer than a question to git. */
const COPY_MS = 600_000;

/** Writes the files of `commit` into `to`, through an index of its own that is then removed. */
async function writeOut(from: string, commit: string, to: string) {
  mkdirSync(to, { recursive: true });
  const index = `${to}.index`;
  try {
    for (const args of [
      ["read-tree", "--no-sparse-checkout", commit],
      ["checkout-index", "--all", "--quiet", `--prefix=${to}/`],
    ]) {
      const done = await git(from, [...QUIET, ...args], COPY_MS, {
        GIT_INDEX_FILE: index,
      });
      if (done.code !== 0)
        throw new NoCode(
          `the code could not be copied: ${done.stderr.trim().split("\n").at(-1) ?? ""}`,
        );
    }
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}

const COPY = /^code-(\d+)-/;

/** Removes the copies of scorings that were killed: their process is gone. */
function removeLeft(folder: string): void {
  for (const name of readdirSync(folder)) {
    const pid = COPY.exec(name)?.[1];
    if (pid !== undefined && !pidAlive(Number(pid)))
      rmSync(join(folder, name), { recursive: true, force: true });
  }
}

const NOT_GIVEN = [
  "### The change",
  "The change and the code cannot be read here, and your working folder is empty. Judge on the rest, and say in your reason that the code was not read.",
].join("\n");

const INTRO = [
  "### The change",
  "Everything the task changed, from where its branch began to its last commit. Your working folder is a copy of the code as it was at that commit: open and search its files to check the change and what is said of it.",
].join("\n");

/** The change of a task and a copy of its code in a folder of `folder`, or why there is none. */
export async function openCode(
  input: CodeInput,
  folder: string,
): Promise<JudgeCode> {
  mkdirSync(folder, { recursive: true });
  removeLeft(folder);
  const holder = mkdtempSync(join(folder, `code-${process.pid}-`));
  const remove = () => rmSync(holder, { recursive: true, force: true });
  try {
    const repos = await taskRepos(input);
    const { text } = renderDiff(await changeOf(repos), DEFAULT_MAX_DIFF_BYTES);
    const cwd = join(holder, "code");
    const alone = repos.length === 1;
    for (const repo of repos)
      await writeOut(repo.from, repo.head, alone ? cwd : join(cwd, repo.dir));
    return {
      text: `${INTRO}\n\n${text}`,
      cwd,
      scored: { given: true, commits: repos.map((repo) => repo.head) },
      remove,
    };
  } catch (error) {
    remove();
    const reason =
      error instanceof NoCode
        ? error.message
        : `the code could not be read: ${describeError(error).split("\n")[0] ?? ""}`;
    return { text: NOT_GIVEN, scored: { given: false, reason }, remove };
  }
}
