/**
 * Which open tasks of a factory would conflict (`ofs meets`, docs/cli.md): found by merging them in
 * git's object store, never by comparing lists of files (885).
 *
 * Landing is played as the runtime's own landing makes it: one commit on the target's tip with the
 * tree of the merge. Another task conflicts with it when it does not merge with that commit, in a
 * file in which it does not conflict with the target already.
 *
 * It only reads (`meets-git.ts`, 886), and nothing is fetched: the target is the newest
 * commit of the branch that the checkout knows (887).
 */
import { join } from "node:path";
import { type Merged, mergeEach } from "../deliver/merge-tree.js";
import { LABEL_LOG_TYPES, taskLabels } from "../deliver/state.js";
import { type Git, SHA } from "../deliver/sync-git.js";
import type { PreparedRepo } from "../exec/events.js";
import { taskWorkspacePath } from "../exec/home.js";
import {
  type Store,
  type TaskRecord,
  TERMINAL_STATUSES,
} from "../exec/store.js";
import { workEvents } from "../exec/rounds.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { RegisteredFactory } from "../registry/config.js";
import { commonDirOf, gitSync } from "../registry/git.js";
import { readRef } from "../registry/git-files.js";
import { changesNothing } from "./found-work-git.js";
import {
  commitOf,
  namedCommit,
  parted,
  Scratch,
  Unavailable,
  type Work,
  workIn,
  worktreeDirs,
  type WorktreeDirs,
} from "./meets-git.js";
import type {
  MeetsLanding,
  MeetsPlace,
  MeetsReport,
  MeetsTask,
  TargetAt,
} from "./meets-types.js";
import { factoryRef, LookupError } from "./records.js";
import type { Runtime } from "./runtime.js";
import { filesOf, namedBase } from "./named-base.js";
import { type ReadRef, targetIn } from "./target-branch.js";

/** How many tasks are read, or landed, beside each other. */
const BESIDE = 8;

/** One repository of a task, on its way to an answer. */
interface Place {
  task: string;
  repo: PreparedRepo;
  dir: string;
  /** The target branch its log or its factory names. */
  base: string | undefined;
  /** What the task's branch was last synced with (`x-ofs.deliver.sync`). */
  synced: { base?: string; target?: string } | undefined;
  report: MeetsPlace;
}

/** A place whose work was read. */
interface Read extends Place {
  at: WorktreeDirs;
  work: Work;
  target: TargetAt;
}

/** A place whose work was merged with its target. */
interface Compared extends Read {
  merged: Merged;
}

/** What one run compares with. */
interface Run {
  scratch: Scratch;
  /** The branch or commit asked about, and the folder the command runs in. */
  asked: { name: string; cwd: string } | undefined;
}

/** Runs `work` for every item, at most `BESIDE` at once. All have ended before a failure is thrown. */
async function eachOf<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
): Promise<void> {
  const left = items.values();
  const worker = async () => {
    for (const item of left) await work(item);
  };
  const ended = await Promise.allSettled(
    Array.from({ length: BESIDE }, worker),
  );
  const failed = ended.find(({ status }) => status === "rejected");
  if (failed?.status === "rejected") throw failed.reason;
}

/** What a report holds before anything was compared. */
const uncompared = (): Omit<MeetsPlace, "repository" | "uncommitted"> => ({
  state: "unavailable",
  conflicts: [],
  meets: [],
  notCompared: [],
  onceLanded: [],
});

/** Runs `work`; what stops it is the reason `places` are not compared, and is returned. */
async function orUnavailable(
  places: readonly Place[],
  work: () => Promise<void>,
): Promise<string | undefined> {
  try {
    await work();
    return undefined;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    for (const { report } of places)
      Object.assign(report, uncompared(), { reason });
    return reason;
  }
}

/** A ref from git's files, and from git in a repository those do not say. */
const readRefOrAsk: ReadRef = (dir, ref) => {
  const known = readRef(dir, ref);
  if (known !== undefined) return known;
  const format = "--format=%(objectname) %(symref)";
  const [id, target] =
    gitSync(dir, ["for-each-ref", format, ref])?.split(" ") ?? [];
  return {
    ...(id !== undefined && { id }),
    ...(target !== undefined && { target }),
  };
};

const isOpen = ({ status }: TaskRecord) => !TERMINAL_STATUSES.includes(status);

/** The open tasks, and each repository of them. */
interface OpenPlaces {
  tasks: MeetsTask[];
  places: Place[];
}

/** The open tasks that have a git worktree, with an empty report for each repository. */
function openPlaces(store: Store): OpenPlaces {
  const tasks: MeetsTask[] = [];
  const places: Place[] = [];
  for (const task of store.listTasks().filter(isOpen)) {
    const events = workEvents(store, task.id, [
      ...LABEL_LOG_TYPES,
      "branch.chosen",
      "workspace.prepared",
      "deliver.pull_request",
      "deliver.synced",
    ]);
    const repos = workspaceRecord(events)?.repos ?? [];
    if (repos.length === 0) continue;
    const base = namedBase(filesOf(store, task.id), events);
    const synced = events
      .flatMap((e) => (e.type === "deliver.synced" ? [e.payload] : []))
      .findLast(({ target }) => target !== undefined);
    const folder = taskWorkspacePath(store.paths, task.id);
    const own = repos.map(
      (repo): Place => ({
        task: task.id,
        repo,
        dir: join(folder, repo.dir),
        base,
        synced,
        report: {
          repository: repo.repository,
          uncommitted: false,
          ...uncompared(),
        },
      }),
    );
    places.push(...own);
    tasks.push({
      id: task.id,
      ...taskLabels(events),
      status: task.status,
      repositories: own.map(({ report }) => report),
    });
  }
  return { tasks, places };
}

/**
 * Reads the work of each place, in groups of the same target: a task on its way to another branch,
 * or in another clone of the repository, does not meet these.
 */
async function readWorks(
  run: Run,
  places: readonly Place[],
): Promise<Read[][]> {
  // One answer for each branch of a repository, so that a fetch meanwhile parts no two tasks.
  const targets = new Map<string, TargetAt>();
  const targetOf = ({ dir, base }: Place, { commonDir }: WorktreeDirs) => {
    const { branch, tip } = targetIn(dir, base, readRefOrAsk) ?? {};
    if (branch === undefined || tip === undefined)
      throw new Unavailable(
        base === undefined
          ? "its target branch is not known: the checkout has no default branch of origin, no main and no master"
          : `the checkout does not have its target branch ${base}`,
      );
    const key = `${commonDir}\0${branch}`;
    const target = targets.get(key) ?? { branch, commit: tip };
    targets.set(key, target);
    return target;
  };
  const groups = new Map<TargetAt, Read[]>();
  await eachOf(places, (place) =>
    orUnavailable([place], async () => {
      const at = await worktreeDirs(place.dir);
      const target = targetOf(place, at);
      place.report.target = target;
      const work = await workIn(run.scratch, at);
      place.report.uncommitted = work.uncommitted;
      const group = groups.get(target) ?? [];
      groups.set(target, group);
      group.push({ ...place, at, work, target });
    }),
  );
  return [...groups.values()];
}

/**
 * The newest commit of the target the repository knows. A target sync fetches the branch and moves
 * no ref, so a task can hold commits of it that the checkout's own ref does not show yet; against
 * that older tip they would count as the task's work. A branch that was rewritten is as its ref
 * says.
 */
async function newestTarget(
  git: Git,
  { branch, commit }: TargetAt,
  group: readonly Read[],
): Promise<string> {
  const known = new Set([commit]);
  for (const { synced } of group)
    if (synced?.base === branch && synced.target !== undefined)
      known.add(synced.target);
  if (known.size === 1) return commit;
  const read = await git(["merge-base", "--independent", ...known]);
  const [tip = "", ...others] = read.stdout.trim().split("\n");
  return read.code === 0 && SHA.test(tip) && others.length === 0 ? tip : commit;
}

/** Whether a task has changed something, against its target and against where it started. */
async function hasChanged(
  git: Git,
  { repo, work, target }: Read,
): Promise<boolean> {
  const { commit } = work;
  const from = await parted(git, target.commit, commit);
  if (from === undefined)
    throw new Unavailable(`it shares no history with ${target.branch}`);
  if (await changesNothing(git, from, commit)) return false;
  // One on top of another task holds that task's change from the start.
  return !(await changesNothing(git, repo.baseCommit, commit));
}

/** Merges each of a group with the target, and says so; those with nothing yet are left out. */
async function withTarget(
  git: Git,
  target: TargetAt,
  group: readonly Read[],
): Promise<Compared[]> {
  const changed: Read[] = [];
  await eachOf(group, (one) =>
    orUnavailable([one], async () => {
      if (await hasChanged(git, one)) changed.push(one);
      else one.report.state = "nothing";
    }),
  );
  const merges = await mergeEach(
    git,
    changed.map(({ work }) => [target.commit, work.commit]),
  );
  return merges.flatMap((merged, i) => {
    const one = changed[i];
    if (one === undefined) return [];
    one.report.state = merged.clean ? "merges" : "conflicts";
    one.report.conflicts = merged.files;
    return [{ ...one, merged }];
  });
}

/** For each of `others`, the files in which it conflicts once `tree` has landed, and only then. */
async function afterLanding(
  git: Git,
  target: TargetAt,
  tree: string,
  others: readonly Compared[],
): Promise<{ other: Compared; files: string[] }[]> {
  if (others.length === 0) return [];
  const landed = await commitOf(git, tree, target.commit);
  const merges = await mergeEach(
    git,
    others.map(({ work }) => [landed, work.commit]),
  );
  return others.flatMap((other, i) => {
    const { clean = true, files: all = [] } = merges[i] ?? {};
    const already = new Set(other.merged.files);
    const files = all.filter((file) => !already.has(file));
    // git can call a merge a conflict and name no file: renames of whole folders that disagree.
    const conflicts = files.length > 0 || (!clean && other.merged.clean);
    return conflicts ? [{ other, files }] : [];
  });
}

/** Adds files to what `one` says of `other`: the two orders of landing may name different ones. */
function meet(one: Compared, other: Compared, files: readonly string[]): void {
  const { meets } = one.report;
  let known = meets.find(({ task }) => task === other.task);
  if (known === undefined) {
    known = { task: other.task, files: [] };
    meets.push(known);
  }
  known.files = [...new Set([...known.files, ...files])].toSorted();
}

/** Lands each task that merges with the target, and merges every other one with the result. */
async function eachOther(
  git: Git,
  target: TargetAt,
  group: readonly Compared[],
): Promise<void> {
  await eachOf(group, async (one) => {
    const others = group.filter((other) => other !== one);
    if (!one.merged.clean) {
      one.report.notCompared = others
        .filter(({ merged }) => !merged.clean)
        .map(({ task }) => task)
        .toSorted();
      return;
    }
    const { tree } = one.merged;
    for (const met of await afterLanding(git, target, tree, others)) {
      meet(one, met.other, met.files);
      meet(met.other, one, met.files);
    }
  });
  for (const { report } of group)
    report.meets.sort((a, b) => a.task.localeCompare(b.task));
}

/** Lands the commit that was asked about, and merges every task with the result. */
async function withCommit(
  git: Git,
  commit: string,
  landing: MeetsLanding,
  group: readonly Compared[],
): Promise<void> {
  const { target } = landing;
  if ((await parted(git, target.commit, commit)) === undefined) {
    landing.reason = `it shares no history with ${target.branch}`;
    return;
  }
  const [merged] = await mergeEach(git, [[target.commit, commit]]);
  if (merged?.clean !== true) {
    landing.conflicts = merged?.files ?? [];
    if (landing.conflicts.length === 0)
      landing.reason = `it conflicts with ${target.branch}, and git names no file`;
    return;
  }
  const met = await afterLanding(git, target, merged.tree, group);
  for (const { other, files } of met) other.report.onceLanded = files;
}

/**
 * The commit a name stands for in a repository: as the folder the command runs in has it when that
 * is of the repository, so `HEAD` is the caller's own, else as its main checkout has it.
 */
async function askedCommit(
  { scratch, asked }: Run,
  commonDir: string,
): Promise<string | undefined> {
  if (asked === undefined) return undefined;
  const here = commonDirOf(asked.cwd) === commonDir ? asked.cwd : commonDir;
  return namedCommit(await scratch.git(here, commonDir), asked.name);
}

/** Compares the tasks of one target with it, and with each other or the commit asked about. */
async function compare(
  run: Run,
  group: readonly Read[],
): Promise<MeetsLanding | undefined> {
  const [first] = group;
  if (first === undefined) return undefined;
  const { at, target } = first;
  let landing: MeetsLanding | undefined;
  const stopped = await orUnavailable(group, async () => {
    const git = await run.scratch.git(at.dir, at.commonDir);
    target.commit = await newestTarget(git, target, group);
    const commit = await askedCommit(run, at.commonDir);
    if (run.asked !== undefined)
      landing = {
        repository: first.repo.repository,
        target,
        ...(commit !== undefined && { commit }),
        conflicts: [],
      };
    const compared = await withTarget(git, target, group);
    if (landing === undefined) await eachOther(git, target, compared);
    else if (commit !== undefined)
      await withCommit(git, commit, landing, compared);
  });
  if (landing !== undefined && stopped !== undefined) landing.reason = stopped;
  return landing;
}

/** Throws when the name that was asked about is no commit anywhere, so that a slip is no answer. */
function refuseUnknown(name: string, landings: readonly MeetsLanding[]): void {
  if (landings.length === 0) return;
  if (landings.some(({ commit }) => commit !== undefined)) return;
  const where = [...new Set(landings.map((l) => l.repository))].join(", ");
  throw new LookupError(
    `${JSON.stringify(name)} names no commit of ${where}. Nothing is fetched here: fetch it first when it is on a remote`,
  );
}

/**
 * What `ofs meets` says of the open tasks of a factory; with `asked`, a branch or a commit, what
 * they conflict with once that has landed.
 */
export async function taskMeets(
  runtime: Runtime,
  entry: RegisteredFactory,
  asked?: string,
): Promise<MeetsReport> {
  const { tasks, places } = openPlaces(runtime.store(entry));
  const { pass } = runtime.config().commands.env;
  const scratch = new Scratch({ parent: runtime.env, pass });
  const landings: MeetsLanding[] = [];
  try {
    const run: Run = {
      scratch,
      asked:
        asked === undefined ? undefined : { name: asked, cwd: runtime.cwd },
    };
    for (const group of await readWorks(run, places)) {
      const landing = await compare(run, group);
      if (landing !== undefined) landings.push(landing);
    }
  } finally {
    scratch.close();
  }
  const report: MeetsReport = { factory: factoryRef(entry), tasks };
  if (asked === undefined) return report;
  refuseUnknown(asked, landings);
  return { ...report, asked, landing: landings };
}
