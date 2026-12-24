/**
 * Failed tasks whose work reached its target branch by another road (docs/cli.md, "Resolved by
 * the runtime"; D-found-work-1): the runner (`ofs start`) finds the work there and appends the
 * task's `task.resolved`, as `ofs resolve` does for a person.
 *
 * **The test** is git's alone: the work is in the target when merging the task's head into the
 * target's tip would change nothing (`git merge-tree --write-tree` gives the target's own tree).
 * That holds after a squash merge and after commits on top, which ancestry does not. A task whose
 * branch changes nothing of its own is never resolved.
 *
 * **When.** Every pass of the runner's loop reads the target's tip from git's files, which starts
 * no program. Only a tip that is not the one of the last look starts a look, and only a look
 * starts git. The tips are kept in memory, so a runner looks once when it starts, and a look that
 * was cut short is made again by the next runner. Nothing is fetched and no forge is asked: the
 * tip is what the checkout's refs say.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { programPath, TOOL_ENV } from "../deliver/programs.js";
import { deliverSettings, rawDeliver } from "../deliver/settings.js";
import { syncedTarget, taskOnto } from "../deliver/state.js";
import { type Git, safeGitIn } from "../deliver/sync-git.js";
import { toolRunner } from "../deliver/target.js";
import { buildCommandEnv } from "../exec/command-env.js";
import type { OfsEvent, PreparedRepo } from "../exec/events.js";
import { factoryCopy } from "../exec/factory-copy.js";
import { factoryState } from "../exec/factory-digest.js";
import { taskWorkspacePath } from "../exec/home.js";
import { type Resolution, resolveFoundTask } from "../exec/resolve-task.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { ownChangeBase } from "../exec/task-base.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { Scope } from "../model/types.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { readRef } from "../registry/git-files.js";
import { mappedCheckout } from "./resolve.js";
import type { Runtime } from "./runtime.js";

/** A task created longer ago than this is left alone. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** The remote whose branches are the targets, as a task branch is cut from its default branch. */
const REMOTE = "refs/remotes/origin/";
/** The branches tried, in order, in a repository that records no default branch of its remote. */
const USUAL_BRANCHES = ["main", "master"];

/** What a task's log says of its work. The task ended, so this holds until its row changes. */
interface TaskWork {
  task: TaskRecord;
  repos: readonly PreparedRepo[];
  /** The target branch, when the task's log or its factory names one; else the default branch. */
  base: string | undefined;
  /** The commit the branch was last synced with (`x-ofs.deliver.sync`). */
  synced: string | undefined;
}

/** A target branch as the checkout has it now. */
interface Target {
  branch: string;
  tip: string;
}

/** One repository of a task, with the folder git is asked in and the target there. */
interface Place {
  repo: PreparedRepo;
  dir: string;
  target: Target;
}

/** One task a look has to judge. */
interface Candidate {
  work: TaskWork;
  places: Place[];
}

/** What is known of one factory between two passes. */
interface Known {
  /** The last event of the factory's log when `works` was read. */
  seq: number;
  works: TaskWork[];
  /** The tip of each target at the last look, by `targetKey`. */
  looked: Map<string, string>;
}

const targetKey = (place: Place) => `${place.dir}\0${place.target.branch}`;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The target branches the stages of a scope declare (`x-ofs.deliver.base`). */
function declaredBases(scope: Scope): string[] {
  return Object.values(scope.stages).flatMap((stage) => {
    const base = deliverSettings(rawDeliver(stage.ext), stage.name)?.base;
    const inside = stage.kind === "scope" ? declaredBases(stage.scope) : [];
    return base === undefined ? inside : [base, ...inside];
  });
}

/**
 * The branch the task's work goes to, when something names it: the one its last delivery or
 * target sync recorded, else the one its factory's files declare (the runtime's copy of the files
 * the task ran under). Not the branch of the task it was started on top of: that one is itself on
 * its way to the default branch.
 */
function namedBase(
  store: Store,
  taskId: string,
  events: readonly OfsEvent[],
): string | undefined {
  let recorded: string | undefined;
  for (const event of events)
    if (
      event.type === "deliver.pull_request" ||
      event.type === "deliver.synced"
    )
      recorded = event.payload.base ?? recorded;
  if (recorded !== undefined && recorded !== taskOnto(events)?.branch)
    return recorded;
  const { digest } = factoryState(store, taskId);
  if (digest === undefined) return undefined;
  const root = factoryCopy(store, digest)?.blueprint?.root;
  const declared = new Set(root === undefined ? [] : declaredBases(root));
  // Stages that name different branches do not say which one this task was for.
  return declared.size === 1 ? [...declared][0] : undefined;
}

function workOf(store: Store, task: TaskRecord): TaskWork {
  const events = store.eventsOf(task.id, [
    "task.created",
    "workspace.prepared",
    "deliver.pull_request",
    "deliver.synced",
  ]);
  const repos = workspaceRecord(events)?.repos ?? [];
  return {
    task,
    repos,
    base: repos.length === 0 ? undefined : namedBase(store, task.id, events),
    synced: syncedTarget(events),
  };
}

/** The tip of `branch`: the remote-tracking branch, else the local one of that name. */
function branchTip(dir: string, branch: string): Target | undefined {
  const tip =
    readRef(dir, `${REMOTE}${branch}`)?.id ??
    readRef(dir, `refs/heads/${branch}`)?.id;
  return tip === undefined ? undefined : { branch, tip };
}

/**
 * The target in the repository `dir` is in, read from git's files. Undefined when there is none,
 * and for a repository whose refs those files do not say (`git-files.ts`): asking git would start
 * a program at every pass.
 */
function targetIn(dir: string, base: string | undefined): Target | undefined {
  if (!existsSync(dir)) return undefined;
  if (base !== undefined) return branchTip(dir, base);
  const head = readRef(dir, `${REMOTE}HEAD`);
  if (head?.id !== undefined && head.target?.startsWith(REMOTE) === true)
    return { branch: head.target.slice(REMOTE.length), tip: head.id };
  // Not the branch checked out: that may be the one a person finishes the task's work on.
  for (const branch of USUAL_BRANCHES) {
    const found = branchTip(dir, branch);
    if (found !== undefined) return found;
  }
  return undefined;
}

export class FoundWork {
  private readonly runtime: Runtime;
  private readonly log: (line: string) => void;
  /** Wakes the runner's loop when a look has ended. */
  private readonly wake: () => void;
  /** The runner's stop: no further task is judged once it is aborted. */
  private readonly stop: AbortSignal;
  private readonly known = new Map<string, Known>();
  private readonly running = new Map<string, Promise<void>>();
  /** Why a factory's tasks could not be looked at, as last said, so it is said once. */
  private readonly said = new Map<string, string>();

  constructor(
    runtime: Runtime,
    log: (line: string) => void,
    wake: () => void,
    stop: AbortSignal,
  ) {
    this.runtime = runtime;
    this.log = log;
    this.wake = wake;
    this.stop = stop;
  }

  /** Looks still running. */
  get busy(): number {
    return this.running.size;
  }

  /** Waits for every look that is running. */
  async settle(): Promise<void> {
    await Promise.allSettled(this.running.values());
  }

  /**
   * Starts a look at the factory's failed and cancelled tasks when the target of one of them moved
   * since the last look. Never throws: a look that cannot be made stops nothing the runner does.
   */
  look(entry: RegisteredFactory, store: Store, config: MachineConfig): void {
    if (!config.resolve.auto || this.running.has(entry.id)) return;
    try {
      const due = this.due(entry, store, config);
      this.said.delete(entry.id);
      if (due.length === 0) return;
      const run = this.judge(entry, store, config, due).finally(() => {
        this.running.delete(entry.id);
        this.wake();
      });
      this.running.set(entry.id, run);
    } catch (error) {
      const why = messageOf(error);
      if (this.said.get(entry.id) !== why)
        this.log(`failed tasks of ${entry.name} not looked at: ${why}`);
      this.said.set(entry.id, why);
    }
  }

  /** The tasks with a target that moved since the last look; the tips become the looked-at ones. */
  private due(
    entry: RegisteredFactory,
    store: Store,
    config: MachineConfig,
  ): Candidate[] {
    const { works, looked } = this.read(entry, store);
    const oldest = store.now() - MAX_AGE_MS;
    // Each target is read once a pass, however many tasks have it.
    const targets = new Map<string, Target | undefined>();
    const due: Candidate[] = [];
    for (const work of works) {
      if (work.task.createdAt < oldest) continue;
      const places: Place[] = [];
      for (const repo of work.repos) {
        const dir =
          mappedCheckout(config.checkouts, repo) ??
          join(taskWorkspacePath(store.paths, work.task.id), repo.dir);
        const key = `${dir}\0${work.base ?? ""}`;
        if (!targets.has(key)) targets.set(key, targetIn(dir, work.base));
        const target = targets.get(key);
        if (target !== undefined) places.push({ repo, dir, target });
      }
      // A repository that cannot be looked at leaves the whole task unknown.
      if (places.length < work.repos.length) continue;
      if (places.some((p) => looked.get(targetKey(p)) !== p.target.tip))
        due.push({ work, places });
    }
    for (const { places } of due)
      for (const place of places)
        looked.set(targetKey(place), place.target.tip);
    return due;
  }

  /** The factory's unresolved failed and cancelled tasks, read again when its log has grown. */
  private read(entry: RegisteredFactory, store: Store): Known {
    const seq = store.maxSeq();
    const before = this.known.get(entry.id);
    if (before?.seq === seq) return before;
    const kept = new Map(before?.works.map((work) => [work.task.id, work]));
    const oldest = store.now() - MAX_AGE_MS;
    const works = [
      ...store.listTasks({ status: "failed" }),
      ...store.listTasks({ status: "cancelled" }),
    ]
      .filter((task) => task.resolved === undefined && task.createdAt >= oldest)
      .map((task) => {
        const work = kept.get(task.id);
        return work?.task.updatedAt === task.updatedAt
          ? work
          : workOf(store, task);
      });
    const looked = before?.looked ?? new Map<string, string>();
    const known: Known = { seq, works, looked };
    this.known.set(entry.id, known);
    return known;
  }

  /** Judges each task in turn and resolves the ones whose work is in their target. */
  private async judge(
    entry: RegisteredFactory,
    store: Store,
    config: MachineConfig,
    due: readonly Candidate[],
  ): Promise<void> {
    const gits = new Map<string, Promise<Git>>();
    const gitOf = (dir: string) => {
      const git = gits.get(dir) ?? this.gitIn(dir, config);
      gits.set(dir, git);
      return git;
    };
    for (const { work, places } of due) {
      if (this.stop.aborted) return;
      const { id } = work.task;
      try {
        const found = await foundIn(work, places, gitOf);
        if (found !== undefined && resolveFoundTask(store, id, found))
          this.log(`${entry.name} ${id} resolved: ${found.note}`);
      } catch (error) {
        this.log(
          `${entry.name} ${id}: cannot tell whether its work is in its target branch: ${messageOf(error)}`,
        );
      }
    }
  }

  /**
   * `git` as the target sync runs it: a merge driver of the checkout's own configuration, which an
   * agent can write, is never started. In a partial clone no missing object is fetched either.
   */
  private async gitIn(dir: string, config: MachineConfig): Promise<Git> {
    const env = buildCommandEnv(
      { parent: this.runtime.env, pass: config.commands.env.pass },
      { ...TOOL_ENV, GIT_NO_LAZY_FETCH: "1" },
    );
    const gitPath = programPath("git", env);
    if (gitPath === undefined) throw new Error("git is not on the PATH");
    const safe = await safeGitIn({ gitPath, run: toolRunner(env) }, dir);
    if ("refused" in safe) throw new Error(safe.refused);
    return safe.git;
  }
}

/**
 * What to record of a task whose work is in its target: in every repository it changed, and in at
 * least one. Undefined for a task that changed nothing or whose work is not, or not all, there.
 */
async function foundIn(
  work: TaskWork,
  places: readonly Place[],
  gitOf: (dir: string) => Promise<Git>,
): Promise<Resolution | undefined> {
  const found: Place[] = [];
  for (const place of places) {
    const { repo, dir, target } = place;
    const head = readRef(dir, `refs/heads/${repo.branch}`)?.id;
    // Without its branch nothing says what the task committed.
    if (head === undefined) return undefined;
    if (head === repo.baseCommit) continue;
    const git = await gitOf(dir);
    const from = await ownChangeBase(dir, repo.baseCommit, work.synced, head);
    const state = await stateOf(git, target.tip, { from, head });
    if (state === "missing") return undefined;
    if (state === "there") found.push(place);
  }
  const [first] = found;
  if (first === undefined) return undefined;
  const where = found.map(({ repo, target }) => {
    const at = `${target.branch} at ${target.tip.slice(0, 12)}`;
    return found.length === 1 ? at : `${at} (${repo.repository})`;
  });
  return {
    note: `its work is in ${where.join(" and ")}`,
    commit: first.target.tip,
    repo: first.repo.repository,
  };
}

/** Whether the change `from`..`head` is in the target, is missing there, or is no change at all. */
async function stateOf(
  git: Git,
  tip: string,
  { from, head }: { from: string; head: string },
): Promise<"there" | "missing" | "nothing"> {
  const read = await git([
    "rev-parse",
    `${tip}^{tree}`,
    `${head}^{tree}`,
    `${from}^{tree}`,
  ]);
  const [there, own, before] = read.stdout.trim().split("\n");
  if (read.code !== 0 || before === undefined)
    throw new Error(
      "git could not read the commits of the task and its target",
    );
  if (own === before) return "nothing";
  const merged = await git([
    "merge-tree",
    "--write-tree",
    "--no-messages",
    tip,
    head,
  ]);
  // 1 is a conflict: the target does not hold the work as the task left it.
  if (merged.code === 1) return "missing";
  if (merged.code !== 0)
    throw new Error(
      `git merge-tree exited with ${merged.code ?? "no code"} (it needs git 2.38 or later)`,
    );
  return merged.stdout.trim() === there ? "there" : "missing";
}
