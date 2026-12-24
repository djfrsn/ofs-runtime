/**
 * Failed tasks whose work reached its target branch by another road (docs/cli.md, "Resolved by
 * the runtime"; D-found-work-1): the runner (`ofs start`) finds the work there and appends the
 * task's `task.resolved`, as `ofs resolve` does for a person.
 *
 * **The signals**, in this order, over the first-parent commits the target got
 * (`landed-work.ts`): a commit whose message names the task, then the first commit into which
 * the task's head merges without changing anything. The second holds after a squash merge and
 * after commits on top, which ancestry does not, and never for a branch that changes nothing.
 *
 * **Almost.** When neither holds, the commit that has most of the task's lines is recorded for a
 * person to answer (`near-match.ts`, D-near-match-1). It never resolves a task.
 *
 * **When.** Every pass of the runner's loop reads the target's tip from git's files, which starts
 * no program. A task is looked at when that tip is not the one of its last look, and only the
 * commits since are tested. What was tested is kept in memory (D-found-work-4), so a runner looks
 * at each task once when it starts, and a look that was cut short is made again by the next runner.
 *
 * **Fetching.** While there is such a task with commits, its target branch is fetched on a slow
 * interval, beside the loop (`target-fetch.ts`). No forge is asked.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  PROGRAM_TIMEOUT_MS,
  programPath,
  runProgram,
  TOOL_ENV,
} from "../deliver/programs.js";
import { deliverSettings, rawDeliver } from "../deliver/settings.js";
import { syncedTarget, taskOnto } from "../deliver/state.js";
import { fetchGitIn, type Git, safeGitIn } from "../deliver/sync-git.js";
import type { RunTool } from "../deliver/target.js";
import { taskTagSetting } from "../deliver/tracker.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { xofs } from "../exec/config.js";
import type { OfsEvent, PreparedRepo } from "../exec/events.js";
import { factoryCopy } from "../exec/factory-copy.js";
import { type DigestedFactory, factoryState } from "../exec/factory-digest.js";
import { taskWorkspacePath } from "../exec/home.js";
import {
  NEAR_MATCH_EVENTS,
  nearMatchState,
  nearMatchText,
} from "../exec/resolution.js";
import { recordNearMatch, resolveFoundTask } from "../exec/resolve-task.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { Scope } from "../model/types.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { readRef } from "../registry/git-files.js";
import {
  foundIn,
  hasCommits,
  nearIn,
  type Place,
  targetKey,
  type Tested,
  type TipPlace,
} from "./landed-work.js";
import { TooLarge } from "./near-match-git.js";
import { mappedCheckout } from "./resolve.js";
import type { Runtime } from "./runtime.js";
import {
  FETCH_ENV,
  FETCH_TIMEOUT_MS,
  REMOTE,
  TargetFetch,
} from "./target-fetch.js";

/** A task created longer ago than this is left alone. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** Where the checkout keeps the remote's branches. */
const TRACKING = `refs/remotes/${REMOTE}/`;
/** The branches tried, in order, in a repository that records no default branch of its remote. */
const USUAL_BRANCHES = ["main", "master"];

/** What a task's log says of its work. The task ended, so this holds until its row changes. */
interface TaskWork {
  task: TaskRecord;
  /** A commit that names the task counts only when it was made after this time, in ms. */
  namedAfter: number;
  /** The tag the task's factory names for the line that names a task (`x-ofs.taskTag`). */
  tag: string | undefined;
  repos: readonly PreparedRepo[];
  /** The target branch, when the task's log or its factory names one; else the default branch. */
  base: string | undefined;
  /** The commit the branch was last synced with (`x-ofs.deliver.sync`). */
  synced: string | undefined;
  /** Whether the task committed anything, once that was read. */
  committed?: boolean;
  /** The tip of each target at the last look, by `targetKey`. */
  seen: Map<string, string>;
  /** What was tested, by `targetKey`. It outlives a change of the task's row. */
  tested: Map<string, Tested>;
}

type Target = Place["target"];

const hasTip = (place: Place): place is TipPlace =>
  place.target.tip !== undefined;

/** One task a look has to judge. */
interface Candidate {
  work: TaskWork;
  places: TipPlace[];
}

/** What is known of one factory between two passes. */
interface Known {
  /** The last event of the factory's log when `works` was read. */
  seq: number;
  works: TaskWork[];
}

/** What a look is made with. */
interface LookAt {
  entry: RegisteredFactory;
  store: Store;
  config: MachineConfig;
}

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

/** The runtime's copy of the factory's files the task ran under, when there is one. */
function filesOf(store: Store, taskId: string): DigestedFactory | undefined {
  const { digest } = factoryState(store, taskId);
  return digest === undefined ? undefined : factoryCopy(store, digest);
}

/**
 * The branch the task's work goes to, when something names it: the one its last delivery or
 * target sync recorded, else the one its factory's files declare. Not the branch of the task it
 * was started on top of: that one is itself on its way to the default branch.
 */
function namedBase(
  files: DigestedFactory | undefined,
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
  const root = files?.blueprint?.root;
  const declared = new Set(root === undefined ? [] : declaredBases(root));
  // Stages that name different branches do not say which one this task was for.
  return declared.size === 1 ? [...declared][0] : undefined;
}

/**
 * The time after which a commit that names the task speaks of its work as it is now. A task that
 * was never retried needs no such time. After a retry it is the task's last end: an earlier commit
 * says nothing of what the retry added.
 */
function namedAfter(events: readonly OfsEvent[]): number {
  if (!events.some(({ type }) => type === "task.retried"))
    return Number.NEGATIVE_INFINITY;
  const end = events.findLast(
    ({ type }) => type === "task.failed" || type === "task.cancelled",
  );
  // Without its end in the log no commit counts as later than it.
  return end === undefined ? Number.POSITIVE_INFINITY : Date.parse(end.time);
}

function workOf(
  store: Store,
  task: TaskRecord,
  tested: Map<string, Tested>,
): TaskWork {
  const events = store.eventsOf(task.id, [
    "task.created",
    "workspace.prepared",
    "deliver.pull_request",
    "deliver.synced",
    "task.failed",
    "task.cancelled",
    "task.retried",
  ]);
  const repos = workspaceRecord(events)?.repos ?? [];
  // A task without a repository has no work to find, so its files are not read.
  const files = repos.length === 0 ? undefined : filesOf(store, task.id);
  return {
    task,
    namedAfter: namedAfter(events),
    tag: taskTagSetting(xofs(files?.ext ?? {}, "factory")["taskTag"]),
    repos,
    base: namedBase(files, events),
    synced: syncedTarget(events),
    seen: new Map(),
    tested,
  };
}

/**
 * `branch` with its tip: the remote-tracking branch, else the local one of that name. Undefined
 * when git's files do not say.
 */
function branchTip(dir: string, branch: string): Target | undefined {
  const tracking = readRef(dir, `${TRACKING}${branch}`);
  if (tracking === undefined) return undefined;
  const tip = tracking.id ?? readRef(dir, `refs/heads/${branch}`)?.id;
  return { branch, tip };
}

/**
 * The target in the repository `dir` is in, read from git's files. Undefined when there is none,
 * and for a repository whose refs those files do not say (`git-files.ts`): asking git would start
 * a program at every pass.
 */
function targetIn(dir: string, base: string | undefined): Target | undefined {
  if (!existsSync(dir)) return undefined;
  if (base !== undefined) return branchTip(dir, base);
  const head = readRef(dir, `${TRACKING}HEAD`);
  if (head?.id !== undefined && head.target?.startsWith(TRACKING) === true)
    return { branch: head.target.slice(TRACKING.length), tip: head.id };
  // Not the branch checked out: that may be the one a person finishes the task's work on.
  for (const branch of USUAL_BRANCHES) {
    const found = branchTip(dir, branch);
    if (found?.tip !== undefined) return found;
  }
  return undefined;
}

export class FoundWork {
  private readonly runtime: Runtime;
  private readonly log: (line: string) => void;
  /** Wakes the runner's loop when a look or a fetch has ended. */
  private readonly wake: () => void;
  /** The runner's stop: no further task is judged once it is aborted, and git is ended. */
  private readonly stop: AbortSignal;
  private readonly known = new Map<string, Known>();
  private readonly running = new Map<string, Promise<void>>();
  /** Why a factory, or a task, by its id, could not be judged, as last said, so it is said once. */
  private readonly said = new Map<string, string>();
  private readonly fetches: TargetFetch;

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
    this.fetches = new TargetFetch(log, stop);
  }

  /** Looks and fetches still running. */
  get busy(): number {
    return this.running.size + this.fetches.busy;
  }

  /** Waits for every look and fetch that is running. */
  async settle(): Promise<void> {
    await Promise.all([
      Promise.allSettled(this.running.values()),
      this.fetches.settle(),
    ]);
  }

  /**
   * Starts a look at the factory's failed and cancelled tasks whose target moved since their last
   * look, and the fetches that are due. Never throws: a look that cannot be made stops nothing the
   * runner does.
   */
  look(entry: RegisteredFactory, store: Store, config: MachineConfig): void {
    if (!config.resolve.auto || this.stop.aborted) return;
    if (this.running.has(entry.id)) return;
    try {
      const due = this.due({ entry, store, config });
      this.said.delete(entry.id);
      if (due.length === 0) return;
      const run = this.judge(entry, store, config, due).finally(() => {
        this.running.delete(entry.id);
        this.again({ entry, store, config });
      });
      this.running.set(entry.id, run);
    } catch (error) {
      const why = messageOf(error);
      if (this.said.get(entry.id) !== why)
        this.log(`failed tasks of ${entry.name} not looked at: ${why}`);
      this.said.set(entry.id, why);
    }
  }

  /**
   * After a look or a fetch: looks at once at a tip that moved meanwhile, so that a runner that
   * drains does not end before it, and wakes the loop.
   */
  private again({ entry, store, config }: LookAt): void {
    this.look(entry, store, config);
    this.wake();
  }

  /**
   * The tasks with a target that moved since their last look; the tips become the looked-at ones.
   * Starts the fetches that are due on the way.
   */
  private due(at: LookAt): Candidate[] {
    const { entry, store, config } = at;
    const { works } = this.read(entry, store);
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
      work.committed ??= hasCommits(places);
      if (work.committed) this.fetch(places, at);
      const ready = places.filter(hasTip);
      if (ready.length < places.length) continue;
      if (ready.every((p) => work.seen.get(targetKey(p)) === p.target.tip))
        continue;
      for (const place of ready)
        work.seen.set(targetKey(place), place.target.tip);
      due.push({ work, places: ready });
    }
    return due;
  }

  /** Starts a fetch of each target whose interval has passed (`resolve.fetchMinutes`). */
  private fetch(places: readonly Place[], at: LookAt): void {
    const everyMs = at.config.resolve.fetchMinutes * 60_000;
    if (everyMs === 0) return;
    for (const { dir, target } of places)
      this.fetches.look(
        { dir, branch: target.branch },
        {
          everyMs,
          now: at.store.now(),
          gitIn: (folder) =>
            fetchGitIn(
              this.tool(at.config, FETCH_TIMEOUT_MS, FETCH_ENV),
              folder,
            ),
          ended: () => this.again(at),
        },
      );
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
          : workOf(store, task, work?.tested ?? new Map());
      });
    const known: Known = { seq, works };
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
        if (found === undefined)
          await this.near(
            { work, places },
            `${entry.name} ${id}`,
            store,
            gitOf,
          );
        else if (resolveFoundTask(store, id, found))
          this.log(`${entry.name} ${id} resolved: ${found.note}`);
      } catch (error) {
        // The stop ended git: the next runner makes this look again.
        if (this.stop.aborted) return;
        this.log(
          `${entry.name} ${id}: cannot tell whether its work is in its target branch: ${messageOf(error)}`,
        );
      }
    }
  }

  /** Records the near match of a task, when there is one to offer; `name` names it in a line. */
  private async near(
    { work, places }: Candidate,
    name: string,
    store: Store,
    gitOf: (dir: string) => Promise<Git>,
  ): Promise<void> {
    const { id } = work.task;
    const state = nearMatchState(store.eventsOf(id, NEAR_MATCH_EVENTS));
    try {
      const found = await nearIn(work, places, gitOf, state);
      if (found !== undefined && recordNearMatch(store, id, found))
        this.log(
          `${name} has a near match, which waits for an answer (ofs show ${id}): ${nearMatchText(found)}`,
        );
    } catch (error) {
      // The stop ends git too, which then looks like a change over the bounds.
      if (this.stop.aborted || !(error instanceof TooLarge)) throw error;
      if (this.said.get(id) !== error.message)
        this.log(`${name} not judged for a near match: ${error.message}`);
      this.said.set(id, error.message);
    }
  }

  /**
   * `git` for a look, as the target sync runs it: a merge driver of the checkout's own
   * configuration, which an agent can write, is never started. In a partial clone no missing
   * object is fetched.
   */
  private async gitIn(dir: string, config: MachineConfig): Promise<Git> {
    const extra = { GIT_NO_LAZY_FETCH: "1" };
    const tool = this.tool(config, PROGRAM_TIMEOUT_MS, extra);
    const safe = await safeGitIn(tool, dir);
    if ("refused" in safe) throw new Error(safe.refused);
    return safe.git;
  }

  /** The `git` of this machine with a delivery's environment; the runner's stop ends what runs. */
  private tool(
    config: MachineConfig,
    timeoutMs: number,
    extra: NodeJS.ProcessEnv,
  ) {
    const env = buildCommandEnv(
      { parent: this.runtime.env, pass: config.commands.env.pass },
      { ...TOOL_ENV, ...extra },
    );
    const gitPath = programPath("git", env);
    if (gitPath === undefined) throw new Error("git is not on the PATH");
    const { stop: signal } = this;
    const run: RunTool = (file, args, cwd, input) =>
      runProgram(file, args, { cwd, env, timeoutMs, input, signal });
    return { gitPath, run };
  }
}
