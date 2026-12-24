/**
 * The near match of a failed task (docs/cli.md, "A near match"; D-near-match-1): the commit of its
 * target that holds most of the lines the task changed, for a person to say whether it is the
 * task's work. `found-work.ts` asks for it after both sure signals said no, and records it.
 *
 * A line counts when the commit adds or removes it too, in the same file; one that is there twice
 * needs two. What is over a bound is a `TooLarge`, and nothing is said of it.
 */
import type { Git } from "../deliver/sync-git.js";
import type { NearMatchFile, NearMatchFound } from "../exec/events/task.js";
import { mayOffer, type NearMatchState } from "../exec/resolution.js";
import type { TargetCommit } from "./found-work-git.js";
import {
  type Change,
  commitChanges,
  commitSizes,
  ownChange,
  ownSizes,
  type Sizes,
  TooLarge,
} from "./near-match-git.js";

/** A change of fewer lines matches by chance. */
const MIN_LINES = 10;
/** The share of the task's lines a commit has to hold, in percent. */
const MIN_PERCENT = 60;
/** The most commits of one look whose lines are read. */
const MAX_COMMITS = 50;

/** What a record holds: files, lines of a file on one side, lines in all, characters of a line. */
const LISTED = { files: 20, fileLines: 20, lines: 100, length: 200 };

/** What the looks so far compared of a task's work in one repository, for one head of it. */
export interface Comparing {
  /** The target's commits no look has compared yet, oldest first. */
  pending: TargetCommit[];
  /** The size of the task's own change, once it was read. */
  own?: Sizes;
  /** The commits that hold enough of the change, oldest first. */
  close: { commit: TargetCommit; matching: number }[];
}

/** One repository the task committed to. */
interface ComparedRepo {
  repo: string;
  /** The target branch its commits are on. */
  branch: string;
  git: () => Promise<Git>;
  /** The task's own change is `from`..`head`. */
  from: string;
  head: string;
  comparing: Comparing;
}

const enough = (matching: number, total: number) =>
  matching * 100 >= total * MIN_PERCENT;

function lineCount(sizes: Sizes): number {
  let count = 0;
  for (const { added, removed } of sizes.values()) count += added + removed;
  return count;
}

/** The most lines a commit of these sizes can share with the task's change. */
function mostShared(own: Sizes, commit: Sizes): number {
  let most = 0;
  for (const [path, { added, removed }] of commit) {
    const task = own.get(path);
    if (task !== undefined)
      most += Math.min(task.added, added) + Math.min(task.removed, removed);
  }
  return most;
}

/** The lines only one of the two has; a line that is there twice needs two. */
function difference(task: readonly string[], target: readonly string[]) {
  const left = new Map<string, number>();
  for (const line of target) left.set(line, (left.get(line) ?? 0) + 1);
  const take = (line: string) => {
    const count = left.get(line) ?? 0;
    if (count > 0) left.set(line, count - 1);
    return count > 0;
  };
  const onlyTask = task.filter((line) => !take(line));
  const onlyTarget = target.filter((line) => take(line));
  return { onlyTask, onlyTarget };
}

function sharedLines(own: Change, commit: Change): number {
  let shared = 0;
  for (const [path, lines] of own) {
    const { onlyTask } = difference(lines, commit.get(path) ?? []);
    shared += lines.length - onlyTask.length;
  }
  return shared;
}

const changeOf = async ({ git, from, head }: ComparedRepo) =>
  ownChange(await git(), from, head);

/** Compares the commits that wait, and keeps the ones that hold enough of the `total` lines. */
async function compare(
  part: ComparedRepo,
  own: Sizes,
  total: number,
): Promise<void> {
  const { pending, close } = part.comparing;
  if (pending.length === 0 || own.size === 0) return;
  const git = await part.git();
  const paths = [...own.keys()];
  const sizes = await commitSizes(git, pending, paths);
  // The sizes alone rule out most commits, so few are read line by line.
  const possible = pending.filter(({ id }) => {
    const size = sizes.get(id);
    return size !== undefined && enough(mostShared(own, size), total);
  });
  if (possible.length === 0) return;
  if (possible.length > MAX_COMMITS)
    throw new TooLarge(
      `${possible.length} commits of the target could hold its work, and at most ${MAX_COMMITS} are compared`,
    );
  const change = await changeOf(part);
  const changes = await commitChanges(git, possible, paths);
  for (const commit of possible) {
    const matching = sharedLines(change, changes.get(commit.id) ?? new Map());
    if (enough(matching, total)) close.push({ commit, matching });
  }
}

/** Cut to its bound, with a sign for each control character: it is printed on a terminal. */
function plain(line: string): string {
  const text = line.replaceAll(/(?!\t)\p{Cc}/gu, "�");
  return text.length > LISTED.length
    ? `${text.slice(0, LISTED.length - 1)}…`
    : text;
}

/** One file with all its differences. */
interface Differing {
  path: string;
  repo?: string;
  only?: "task" | "target" | undefined;
  onlyTask: readonly string[];
  onlyTarget: readonly string[];
}

/** What the task changed in its other repositories: the commit has none of it. */
async function elsewhere(
  parts: readonly ComparedRepo[],
  part: ComparedRepo,
): Promise<Differing[]> {
  const others = parts.filter((other) => other !== part);
  const files = await Promise.all(
    others.map(async (other) =>
      [...(await changeOf(other))].map(
        ([path, onlyTask]): Differing => ({
          path,
          repo: other.repo,
          only: "task",
          onlyTask,
          onlyTarget: [],
        }),
      ),
    ),
  );
  return files.flat();
}

/** Where a file stands in the list: what the task's work has and the commit has not comes first. */
function rank({ only, onlyTask }: Differing): number {
  if (onlyTask.length > 0 || only === "task") return 0;
  return only === undefined ? 1 : 2;
}

/** The files that differ: those with something only the task has first, the commit's own last. */
async function differing(
  parts: readonly ComparedRepo[],
  part: ComparedRepo,
  commit: TargetCommit,
): Promise<Differing[]> {
  const own = await changeOf(part);
  const changes = await commitChanges(await part.git(), [commit]);
  const theirs: Change = changes.get(commit.id) ?? new Map();
  const only = (path: string) => {
    if (!theirs.has(path)) return "task";
    return own.has(path) ? undefined : "target";
  };
  const here = [...new Set([...own.keys(), ...theirs.keys()])].map(
    (path): Differing => ({
      path,
      only: only(path),
      ...difference(own.get(path) ?? [], theirs.get(path) ?? []),
    }),
  );
  return [...here, ...(await elsewhere(parts, part))]
    .filter(
      (file) =>
        file.only !== undefined ||
        file.onlyTask.length + file.onlyTarget.length > 0,
    )
    .toSorted((a, b) => rank(a) - rank(b));
}

/** The bounded list a record holds. */
function listed(files: readonly Differing[]): NearMatchFile[] {
  let room = LISTED.lines;
  const some = (lines: readonly string[]) => {
    const taken = lines.slice(0, Math.min(room, LISTED.fileLines));
    room -= taken.length;
    return taken.map((line) => plain(line));
  };
  return files
    .slice(0, LISTED.files)
    .map(({ path, repo, only, onlyTask, onlyTarget }) => {
      const file: NearMatchFile = {
        path: plain(path),
        taskLines: onlyTask.length,
        onlyTask: some(onlyTask),
        targetLines: onlyTarget.length,
        onlyTarget: some(onlyTarget),
      };
      if (repo !== undefined) file.repo = repo;
      if (only !== undefined) file.only = only;
      return file;
    });
}

/** Compares what waits; how many lines the task changed in all its repositories. */
async function compareAll(parts: readonly ComparedRepo[]): Promise<number> {
  const sized: { part: ComparedRepo; own: Sizes }[] = [];
  let total = 0;
  for (const part of parts) {
    const { comparing, git, from, head } = part;
    const own = comparing.own ?? (await ownSizes(await git(), from, head));
    comparing.own = own;
    total += lineCount(own);
    sized.push({ part, own });
  }
  for (const { part, own } of sized) {
    if (total >= MIN_LINES) await compare(part, own, total);
    part.comparing.pending = [];
  }
  return total;
}

/**
 * The best commit of those compared so far that `state` lets the runner offer. Throws `TooLarge`
 * when a bound was met: the commits of that look are then not compared again.
 */
export async function nearMatch(
  parts: readonly ComparedRepo[],
  state: NearMatchState,
): Promise<NearMatchFound | undefined> {
  let total: number;
  try {
    total = await compareAll(parts);
  } catch (error) {
    if (error instanceof TooLarge)
      for (const { comparing } of parts) comparing.pending = [];
    throw error;
  }
  let best: (Comparing["close"][number] & { part: ComparedRepo }) | undefined;
  for (const part of parts)
    for (const { commit, matching } of part.comparing.close)
      if (
        // Another repository's branch can have moved since, and changed the total.
        enough(matching, total) &&
        matching > (best?.matching ?? 0) &&
        mayOffer(state, { commit: commit.id, matching, total })
      )
        best = { commit, matching, part };
  if (best === undefined) return undefined;
  const { commit, matching, part } = best;
  const files = await differing(parts, part, commit);
  return {
    kind: "found",
    repo: part.repo,
    branch: part.branch,
    commit: commit.id,
    title: plain(commit.message.split("\n", 1)[0] ?? ""),
    committedAt: new Date(commit.committedAt).toISOString(),
    matching,
    total,
    files: listed(files),
    filesTotal: files.length,
  };
}
