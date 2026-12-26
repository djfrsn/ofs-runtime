/**
 * The versions a factory released, and the tasks in one that a person still has to say something of
 * (docs/execution.md, "Marking a version done"). Read only, for `ofs done`, the Inbox and the act
 * behind it: nothing is stored of a version, so it waits for as long as one of its tasks does.
 *
 * A version is an accepted output that says `result: released` with a `version` and a `commit`, as
 * a landing says `result: merged`. A task waits in it when it has ended, its landed change is in
 * the version's commit, and it lacks a mark that its own states say a person gives.
 */
import { existsSync } from "node:fs";
import type { TaskMark } from "../exec/states-types.js";
import { factoryCopy } from "../exec/factory-copy.js";
import { factoryState } from "../exec/factory-digest.js";
import { landedOf } from "../exec/landed.js";
import type { Store } from "../exec/store.js";
import { TRACE_LOG_TYPES, traceOf } from "../exec/task-states.js";
import type { RepoRef } from "../model/types.js";
import { fieldsOf, textOf } from "../numbers/payload.js";
import { checkoutFor, repoLabel } from "../registry/remote.js";
import {
  COMMIT_ID,
  type CommitReach,
  heldBy,
  knownIn,
  lacks,
} from "./commit-reach.js";

/** One version the log says was released. */
interface Release {
  version: string;
  /** The commit as the output named it. */
  commit: string;
  at: string;
  /** The task that released it. */
  taskId: string;
}

/** A version whose commit a checkout of this machine has. */
interface PlacedRelease extends Release {
  /** The full id. */
  commit: string;
  repository: string;
  /** A folder of this machine: for asking git, and never for an answer of the server. */
  dir: string;
}

/** A task a person has not said is done, and the marks it lacks. */
interface WaitingTask {
  id: string;
  marks: string[];
}

export interface WaitingVersion extends PlacedRelease {
  tasks: WaitingTask[];
}

/** What a task's log says that decides whether it waits in a version. */
interface Standing {
  /** The commits it landed with, the newest first. */
  commits: string[];
  /** Each mark a person gives, with what was said of it last. */
  marks: ReadonlyMap<string, TaskMark | undefined>;
}

/** What was read of a store. A log only grows, so each event is read once. */
interface Kept {
  taskSeq: number;
  seq: number;
  /** The tasks that had a mark a person gives, at some time. */
  readonly asked: Set<string>;
  /** The newest last. */
  readonly releases: Release[];
  /** Dropped when the log says more of the task. */
  readonly standing: Map<string, Standing | undefined>;
  readonly repositories: Map<string, readonly RepoRef[]>;
  /** The full id of a commit by its folder and name; undefined and when that was asked. */
  readonly ids: Map<string, { id: string | undefined; at: number }>;
  /** What git said last of a version's tasks. */
  readonly reach: Map<string, { key: string; at: number; reach: CommitReach }>;
}

const KEPT = new WeakMap<Store, Kept>();

/** A commit that was not there may be fetched, which no event says: it is asked for again after this. */
const ASK_AGAIN_MS = 30_000;

const NAMES_STATES = ["task.created", "factory.accepted"] as const;

/** What can change whether a task waits; `output.accepted` also says that a version is out. */
const CHANGES_STANDING = [
  ...NAMES_STATES,
  ...TRACE_LOG_TYPES,
  "output.accepted",
  "task.intervened",
  "task.resolved",
  "task.retried",
  "task.completed",
  "task.failed",
  "task.cancelled",
] as const;

function releaseIn(taskId: string, body: string): Release | undefined {
  if (!body.includes('"released"')) return undefined;
  const event = fieldsOf(JSON.parse(body));
  const outputs = fieldsOf(fieldsOf(event["payload"])["outputs"]);
  if (outputs["result"] !== "released") return undefined;
  const version = textOf(outputs["version"])?.trim();
  const commit = textOf(outputs["commit"]);
  const at = textOf(event["time"]);
  if (!version || at === undefined || !COMMIT_ID.test(commit ?? ""))
    return undefined;
  return { version, commit: commit ?? "", at, taskId };
}

/** What the log says by now. One without a mark that a person gives is not read any further. */
function readLog(store: Store): Kept {
  const kept: Kept = KEPT.get(store) ?? {
    taskSeq: 0,
    seq: 0,
    asked: new Set(),
    releases: [],
    standing: new Map(),
    repositories: new Map(),
    ids: new Map(),
    reach: new Map(),
  };
  KEPT.set(store, kept);
  const max = store.maxSeq();
  if (max > kept.taskSeq)
    for (const row of store.rawEvents({
      afterSeq: kept.taskSeq,
      types: [...NAMES_STATES],
    })) {
      kept.taskSeq = row.seq;
      if (row.body.includes('"personMarks"')) kept.asked.add(row.taskId);
    }
  kept.taskSeq = Math.max(kept.taskSeq, max);
  if (kept.asked.size === 0 || max <= kept.seq) return kept;
  for (const row of store.rawEvents({
    afterSeq: kept.seq,
    types: [...CHANGES_STANDING],
  })) {
    kept.seq = row.seq;
    kept.standing.delete(row.taskId);
    if (row.type !== "output.accepted") continue;
    const release = releaseIn(row.taskId, row.body);
    if (release !== undefined) kept.releases.push(release);
  }
  kept.seq = Math.max(kept.seq, max);
  return kept;
}

/** The marks a person gives, of the states the task has. */
export const personMarksOf = (store: Store, taskId: string): string[] =>
  (factoryState(store, taskId).states ?? []).flatMap(
    ({ personMarks = [] }) => personMarks,
  );

/**
 * How the task stands as its log says now; undefined for one that has not ended, was cancelled, has
 * landed nothing, or has no mark that a person gives.
 */
function standingOf(store: Store, taskId: string): Standing | undefined {
  const task = store.getTask(taskId);
  if (task?.status !== "completed" && task?.status !== "failed")
    return undefined;
  const names = personMarksOf(store, taskId);
  const landed = landedOf(store, task);
  if (names.length === 0 || landed === undefined) return undefined;
  const { marks } = traceOf(store.eventsOf(taskId, TRACE_LOG_TYPES));
  return {
    commits: landed.commits,
    marks: new Map(names.map((name) => [name, marks.get(name)])),
  };
}

/** The marks the task still needs from a person for a version with this commit and reach. */
function lacking(
  { commits, marks }: Standing,
  commit: string,
  { known, held }: CommitReach,
): string[] {
  const newest = commits.find((name) => known.has(name));
  if (newest === undefined || !held.has(newest)) return [];
  return [...marks].flatMap(([name, has]) =>
    lacks(has, { result: "green", commit }, (id) => held.has(id)) ? name : [],
  );
}

/** The repositories of the factory a task ran under, which is where it released from. */
function repositoriesOf(
  store: Store,
  kept: Kept,
  taskId: string,
): readonly RepoRef[] {
  const { digest = "" } = factoryState(store, taskId);
  const known = kept.repositories.get(digest);
  if (known !== undefined) return known;
  const read = factoryCopy(store, digest)?.repositories ?? [];
  kept.repositories.set(digest, read);
  return read;
}

async function fullId(
  kept: Kept,
  now: number,
  dir: string,
  commit: string,
): Promise<string | undefined> {
  const key = `${dir}\n${commit}`;
  const known = kept.ids.get(key);
  if (known?.id !== undefined) return known.id;
  if (known !== undefined && now - known.at < ASK_AGAIN_MS) return undefined;
  const id = (await knownIn(dir, [commit])).get(commit);
  kept.ids.set(key, { id, at: now });
  return id;
}

/** The release with the checkout that has its commit, looked for in those `among` keeps. */
async function placed(
  store: Store,
  checkouts: Record<string, string>,
  release: Release,
  among: (dir: string) => boolean = () => true,
): Promise<PlacedRelease | undefined> {
  const kept = readLog(store);
  for (const repo of repositoriesOf(store, kept, release.taskId)) {
    const dir = checkoutFor(checkouts, repo);
    if (dir === undefined || !among(dir) || !existsSync(dir)) continue;
    const commit = await fullId(kept, store.now(), dir, release.commit);
    if (commit !== undefined)
      return { ...release, commit, repository: repoLabel(repo), dir };
  }
  return undefined;
}

/** What git says of the commits of every task that may wait, for one version. */
async function reachOf(
  store: Store,
  { dir, commit }: PlacedRelease,
): Promise<{ standing: Map<string, Standing>; reach: CommitReach }> {
  const kept = readLog(store);
  const standing = new Map<string, Standing>();
  for (const id of kept.asked) {
    if (!kept.standing.has(id)) kept.standing.set(id, standingOf(store, id));
    const one = kept.standing.get(id);
    if (one !== undefined) standing.set(id, one);
  }
  const asked = new Set(
    [...standing.values()].flatMap(({ commits, marks }) => [
      ...commits,
      ...[...marks.values()].flatMap((has) => has?.commit ?? []),
    ]),
  );
  const key = [commit, ...[...asked].toSorted()].join("\n");
  const last = kept.reach.get(dir);
  if (
    last?.key === key &&
    (last.reach.known.size === asked.size ||
      store.now() - last.at < ASK_AGAIN_MS)
  )
    return { standing, reach: last.reach };
  const reach = await heldBy(dir, commit, [...asked]);
  kept.reach.set(dir, { key, at: store.now(), reach });
  return { standing, reach };
}

async function waitingIn(
  store: Store,
  release: PlacedRelease,
): Promise<WaitingVersion & { reach: CommitReach }> {
  const { standing, reach } = await reachOf(store, release);
  const tasks = [...standing].flatMap(([id, one]) => {
    const marks = lacking(one, release.commit, reach);
    return marks.length > 0 ? [{ id, marks }] : [];
  });
  return { ...release, tasks, reach };
}

/**
 * The versions that wait for a person: for each checkout the newest version it has, with every task
 * in it that waits. What an earlier version left unanswered is in the newer one too, so there is one
 * of each.
 */
export async function waitingVersions(
  store: Store,
  checkouts: Record<string, string>,
): Promise<WaitingVersion[]> {
  const seen = new Set<string>();
  const out: WaitingVersion[] = [];
  for (const release of readLog(store).releases.toReversed()) {
    const found = await placed(
      store,
      checkouts,
      release,
      (dir) => !seen.has(dir),
    );
    if (found === undefined) continue;
    seen.add(found.dir);
    const { reach: _reach, ...waiting } = await waitingIn(store, found);
    if (waiting.tasks.length > 0) out.push(waiting);
  }
  return out;
}

/** A version as an answer to it needs it: with what waits in it, and how a task stands right now. */
export interface AnswerableVersion extends WaitingVersion {
  isHeld: (commit: string) => boolean;
  /** The marks the task lacks as its log says now, for the transaction that writes them. */
  lackingNow: (taskId: string) => string[];
}

/** The version of this name, or with this commit; the newest when several have it. */
export async function versionNamed(
  store: Store,
  checkouts: Record<string, string>,
  named: string,
): Promise<AnswerableVersion | undefined> {
  const id = COMMIT_ID.test(named) ? named.toLowerCase() : undefined;
  let found: PlacedRelease | undefined;
  for (const release of readLog(store).releases.toReversed()) {
    // The output may have named its commit by a part of the id, which the full one begins with.
    const said = release.commit.toLowerCase();
    const isIt =
      id !== undefined && (said.startsWith(id) || id.startsWith(said));
    if (release.version !== named && !isIt) continue;
    const one = await placed(store, checkouts, release);
    if (one?.version !== named && !(id && one?.commit.startsWith(id))) continue;
    found = one;
    break;
  }
  if (found === undefined) return undefined;
  const { reach, ...waiting } = await waitingIn(store, found);
  return {
    ...waiting,
    isHeld: (commit) => reach.held.has(commit),
    lackingNow: (taskId) => {
      const standing = standingOf(store, taskId);
      return standing === undefined
        ? []
        : lacking(standing, found.commit, reach);
    },
  };
}

/** The versions the log has, the newest first and each name once. */
export const releasedVersions = (store: Store): string[] => [
  ...new Set(
    readLog(store)
      .releases.map(({ version }) => version)
      .toReversed(),
  ),
];
