/**
 * What git says of a failed task's work and its target branch (`found-work.ts`; docs/cli.md,
 * "Resolved by the runtime"): the commits the target got, the tasks a commit's message names, and
 * the commit at which the work was in the target.
 */
import type { Git } from "../deliver/sync-git.js";
import { DEFAULT_TASK_TAG } from "../deliver/tracker.js";

/** The most commits of a target one look reads for a task, the newest ones (D-found-work-4). */
const MAX_COMMITS = 300;

/** One commit of a target branch. */
export interface TargetCommit {
  id: string;
  /** The id of its tree. */
  tree: string;
  /** When it was committed, in ms; a forge writes the time of the merge. */
  committedAt: number;
  message: string;
}

/** A line that gives a task id to a tag, read as a git trailer: blanks may stand around the colon. */
const TRAILER = /^([A-Za-z0-9-]+)[ \t]*:[ \t]*(t-[a-z0-9]{4,16})[ \t]*$/gm;
/**
 * The tags read whatever a factory names, in lower case: the default, and `Task`, which the runtime
 * wrote before it. Commits made then, or by another machine, carry them (D-task-tag-2).
 */
const ALWAYS_READ = [DEFAULT_TASK_TAG, "task"];
/** Any task id, as a word. */
const ANY_ID = /(?<![\w-])t-[a-z0-9]{4,16}(?![\w-])/g;
/**
 * Where a message says whose work it is, in a paragraph put on one line: `task <id>` or
 * `task <name> (<id>)`, with or without `factory` or `dogfood` before it, at the start of the
 * paragraph or after `(`, `;`, `work of` or `ofs runtime for`. So "follows task <id>" is none.
 */
const OWN_ID =
  /(?:^|[(;] ?|\b(?:work of|ofs runtime for) )(?:the )?(?:(?:[Ff]actory|[Dd]ogfood) )?[Tt]ask (?:[\w.#-]+ \()?t-[a-z0-9]{4,16}(?![\w-])/;

/**
 * The tasks a commit's message says it is the work of. Every `<tag>: <id>` line counts whose tag is
 * `tag`, the factory's own (`x-ofs.taskTag`), or one of `ALWAYS_READ`, in any case. Without one, a
 * message that holds one task id only names that task when the id is written as `OWN_ID` reads; the
 * message of a revert quotes the one it takes back and names none (D-found-work-6).
 */
export function namedTasks(message: string, tag?: string): ReadonlySet<string> {
  const text = message.replaceAll("\r", "");
  const tags = new Set(ALWAYS_READ);
  if (tag !== undefined) tags.add(tag.toLowerCase());
  const trailers = [...text.matchAll(TRAILER)].flatMap(([, key = "", id]) =>
    id !== undefined && tags.has(key.toLowerCase()) ? [id] : [],
  );
  if (trailers.length > 0) return new Set(trailers);
  const ids = new Set(text.match(ANY_ID));
  if (ids.size !== 1 || text.startsWith('Revert "')) return new Set();
  const named = text
    .split(/\n\s*\n/)
    .some((part) => OWN_ID.test(part.replaceAll(/\s+/g, " ").trim()));
  return named ? ids : new Set();
}

/**
 * The first-parent commits of `tip` that none of `known` holds, oldest first: at most the
 * `MAX_COMMITS` newest.
 */
export async function newCommits(
  git: Git,
  tip: string,
  known: readonly string[],
): Promise<TargetCommit[]> {
  const read = await git([
    "rev-list",
    "--first-parent",
    "--reverse",
    `--max-count=${MAX_COMMITS}`,
    "--no-commit-header",
    "--format=%H%x00%T%x00%ct%x00%B%x00",
    tip,
    ...known.map((commit) => `^${commit}`),
  ]);
  if (read.code !== 0)
    throw new Error("git could not read the commits of the target");
  const fields = read.stdout.split("\0");
  const commits: TargetCommit[] = [];
  for (let i = 0; i + 3 < fields.length; i += 4)
    commits.push({
      id: (fields[i] ?? "").trim(),
      tree: fields[i + 1] ?? "",
      committedAt: Number(fields[i + 2]) * 1000,
      message: fields[i + 3] ?? "",
    });
  return commits;
}

/** When `commit` was committed, in ms; git keeps whole seconds. */
export async function committedAt(git: Git, commit: string): Promise<number> {
  const read = await git([
    "rev-list",
    "--max-count=1",
    "--no-commit-header",
    "--format=%ct",
    commit,
  ]);
  if (read.code !== 0)
    throw new Error("git could not read the commits of the task");
  return Number(read.stdout) * 1000;
}

/** Whether the change `from`..`head` changes nothing. */
export async function changesNothing(
  git: Git,
  from: string,
  head: string,
): Promise<boolean> {
  const read = await git(["rev-parse", `${head}^{tree}`, `${from}^{tree}`]);
  const [own, before] = read.stdout.trim().split("\n");
  if (read.code !== 0 || before === undefined)
    throw new Error("git could not read the commits of the task");
  return own === before;
}

/**
 * The first of `commits` that holds the work of `head`: merging `head` into it is no conflict and
 * gives its own tree. One git process, however many commits there are.
 */
export async function landedAt(
  git: Git,
  head: string,
  commits: readonly TargetCommit[],
): Promise<string | undefined> {
  if (commits.length === 0) return undefined;
  const merged = await git(
    ["merge-tree", "--write-tree", "--stdin", "--no-messages", "--name-only"],
    commits.map(({ id }) => `${id} ${head}\n`).join(""),
  );
  if (merged.code !== 0)
    throw new Error(
      `git merge-tree exited with ${merged.code ?? "no code"} (it needs git 2.39 or later)`,
    );
  // For each merge: 1 when it is clean, its tree, the files in conflict, and an empty field.
  const fields = merged.stdout.split("\0");
  let at = 0;
  for (const { id, tree } of commits) {
    if (fields[at] === "1" && fields[at + 1] === tree) return id;
    const end = fields.indexOf("", at);
    if (end === -1)
      throw new Error("git merge-tree did not answer for every commit");
    at = end + 1;
  }
  return undefined;
}
