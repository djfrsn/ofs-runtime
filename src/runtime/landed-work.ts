/**
 * Judging one failed task (`found-work.ts`): whether its work is in its target, by the commits the
 * target got since the last look. What a look tested is kept with the task, so no commit is tested
 * twice for the same head of its branch (D-found-work-4).
 */
import type { Git } from "../deliver/sync-git.js";
import type { PreparedRepo } from "../exec/events.js";
import type { NearMatchFound } from "../exec/events/task.js";
import type { NearMatchState } from "../exec/resolution.js";
import type { Resolution } from "../exec/resolve-task.js";
import { ownChangeBase } from "../exec/task-base.js";
import { readRef } from "../registry/git-files.js";
import {
  changesNothing,
  committedAt,
  landedAt,
  namedTasks,
  newCommits,
  type TargetCommit,
} from "./found-work-git.js";
import { foundNote } from "./found-note.js";
import { type Comparing, nearMatch } from "./near-match.js";

/** What the looks so far found of a task's work in one repository. */
export interface Tested {
  /** The head of the task's branch they were made with. */
  head: string;
  /** The commit the task's own change starts at. */
  from: string;
  /** The task's commits, taken together, change nothing. */
  empty: boolean;
  /** The target's tip at the last look: the commits it holds are tested. */
  tip: string;
  /** The first commit of the target that held the work. */
  landed: string | undefined;
  /** What was compared for a near match (`near-match.ts`). */
  comparing: Comparing;
}

/** What judging a task needs of it. */
interface Judged {
  task: { id: string };
  /** A commit that names the task counts only when it was made after this time, in ms. */
  namedAfter: number;
  /** The tag its factory names for the line that names a task (`x-ofs.taskTag`). */
  tag: string | undefined;
  /** The commit the branch was last synced with (`x-ofs.deliver.sync`). */
  synced: string | undefined;
  /** What was tested, by `targetKey`. */
  tested: Map<string, Tested>;
}

/** One repository of a task, with the folder git is asked in and the target there. */
export interface Place {
  repo: PreparedRepo;
  dir: string;
  /** The target branch as the checkout has it now; without a tip it was never fetched. */
  target: { branch: string; tip: string | undefined };
}

/** A place whose target has a commit to look at. */
export interface TipPlace extends Place {
  target: { branch: string; tip: string };
}

export const targetKey = (place: Place) =>
  `${place.dir}\0${place.target.branch}`;

/** The commit the task's branch is at; undefined when the branch is gone. */
const headIn = ({ repo, dir }: Place) =>
  readRef(dir, `refs/heads/${repo.branch}`)?.id;

/** Whether the task committed something in one of its repositories. */
export const hasCommits = (places: readonly Place[]) =>
  places.some((place) => {
    const head = headIn(place);
    return head !== undefined && head !== place.repo.baseCommit;
  });

/** One repository the task committed to, at one look. */
interface Look {
  place: TipPlace;
  head: string;
  /** What the looks before this one found with the same head. */
  before: Tested | undefined;
  from: string;
  /** The target's commits that no look has tested, oldest first. */
  commits: TargetCommit[];
}

/** Reads what the target got since the last look; starts no git when its tip was tested. */
async function readTarget(
  work: Judged,
  place: TipPlace,
  head: string,
  gitOf: (dir: string) => Promise<Git>,
): Promise<Look> {
  const { repo, dir, target } = place;
  const last = work.tested.get(targetKey(place));
  // A retry or a person moved the branch: other work, which no commit was tested for.
  const before = last?.head === head ? last : undefined;
  if (before?.tip === target.tip)
    return { place, head, before, from: before.from, commits: [] };
  const git = await gitOf(dir);
  // What the task started from, or merged since, cannot hold the work it did on top of it.
  const from =
    before?.from ??
    (await ownChangeBase(dir, repo.baseCommit, work.synced, head));
  const known = before === undefined ? [from] : [from, before.tip];
  const commits = await newCommits(git, target.tip, known);
  return { place, head, before, from, commits };
}

/** Tests the commits a look read, unless an earlier one held the work, and keeps the answer. */
async function testWork(
  work: Judged,
  look: Look,
  gitOf: (dir: string) => Promise<Git>,
): Promise<Tested> {
  const { place, head, before, from, commits } = look;
  const { tip } = place.target;
  if (before?.tip === tip) return before;
  const git = await gitOf(place.dir);
  const empty = before?.empty ?? (await changesNothing(git, from, head));
  let landed = before?.landed;
  if (landed === undefined && !empty)
    landed = await landedAt(git, head, commits);
  const comparing = before?.comparing ?? { pending: [], close: [] };
  comparing.pending.push(...commits);
  const tested: Tested = { head, from, empty, tip, landed, comparing };
  work.tested.set(targetKey(place), tested);
  return tested;
}

const placeText = ({ target }: Place, commit: string) =>
  `${target.branch} at ${commit.slice(0, 12)}`;

/**
 * The first signal: a commit of a target whose message names the task, made after `namedAfter` and
 * not before the last commit of the task's branches. An older one says nothing of what the task
 * added since (D-task-tag-3).
 */
async function namedIn(
  looks: readonly Look[],
  { task: { id }, namedAfter, tag }: Judged,
  gitOf: (dir: string) => Promise<Git>,
): Promise<Resolution | undefined> {
  const naming = looks.flatMap(({ place, commits }) =>
    commits
      .filter(
        (one) =>
          one.committedAt > namedAfter && namedTasks(one.message, tag).has(id),
      )
      .map((commit) => ({ place, commit })),
  );
  // Git is asked only now: most looks find no commit that names the task.
  if (naming.length === 0) return undefined;
  const own = await Promise.all(
    looks.map(async ({ place, head }) =>
      committedAt(await gitOf(place.dir), head),
    ),
  );
  const last = Math.max(...own);
  const found = naming.find(({ commit }) => commit.committedAt >= last);
  if (found === undefined) return undefined;
  const { place, commit } = found;
  return {
    note: foundNote(placeText(place, commit.id), "named"),
    commit: commit.id,
    repo: place.repo.repository,
  };
}

/**
 * What to record of a task whose work is in its target: a new commit there names it, or the work
 * merges without a change in every repository the task changed, and in at least one. Undefined for
 * a task that committed nothing or whose work is not, or not all, there.
 */
export async function foundIn(
  work: Judged,
  places: readonly TipPlace[],
  gitOf: (dir: string) => Promise<Git>,
): Promise<Resolution | undefined> {
  const looks: Look[] = [];
  for (const place of places) {
    const head = headIn(place);
    // Without its branch nothing says what the task committed.
    if (head === undefined) return undefined;
    if (head === place.repo.baseCommit) continue;
    looks.push(await readTarget(work, place, head, gitOf));
  }
  const named = await namedIn(looks, work, gitOf);
  if (named !== undefined) return named;
  const found: { place: Place; commit: string }[] = [];
  let missing = false;
  for (const look of looks) {
    const { empty, landed } = await testWork(work, look, gitOf);
    if (landed !== undefined) found.push({ place: look.place, commit: landed });
    else if (!empty) missing = true;
  }
  const [first] = found;
  if (missing || first === undefined) return undefined;
  const where = found.map(({ place, commit }) => {
    const at = placeText(place, commit);
    return found.length === 1 ? at : `${at} (${place.repo.repository})`;
  });
  return {
    note: foundNote(where.join(" and "), "no-change"),
    commit: first.commit,
    repo: first.place.repo.repository,
  };
}

/**
 * The commit that holds most of the task's change and may be offered to a person, among those
 * `foundIn` tested: asked only after it found nothing. None when a branch of the task is gone, since
 * the lines it changed are then not known. Throws `TooLarge` over a bound.
 */
export async function nearIn(
  work: Judged,
  places: readonly TipPlace[],
  gitOf: (dir: string) => Promise<Git>,
  state: NearMatchState,
): Promise<NearMatchFound | undefined> {
  if (places.some((place) => headIn(place) === undefined)) return undefined;
  const parts = places.flatMap((place) => {
    const tested = work.tested.get(targetKey(place));
    if (tested === undefined || tested.head !== headIn(place)) return [];
    const { from, head, comparing } = tested;
    const git = () => gitOf(place.dir);
    const { branch } = place.target;
    const { repository: repo } = place.repo;
    return [{ repo, branch, git, from, head, comparing }];
  });
  return nearMatch(parts, state);
}
