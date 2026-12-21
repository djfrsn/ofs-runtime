/**
 * The factory a task runs under (decisions 256 to 259, roadmap E7).
 *
 * A runtime process builds a factory from its files and keeps it while the factory has tasks
 * in flight; every new process reads the files again. So that a factory edited while a task
 * waits does not change that task's rules unnoticed, `task.created` records a digest of the
 * resolved factory, and each `run` compares it with the digest of the factory the process built;
 * when those differ, the files are read again, and a build older than the files (the task's
 * digest is the files') stops the run with `StaleBuildError` and no event (260). When the
 * task's digest differs from the files, the task does not continue: `factory.changed` is logged once per new digest
 * and the run stops with `FactoryChangedError`, until a person accepts the change through
 * `ofs accept` (`factory.accepted`). A task created before the digest existed gets one recorded
 * late (`factory.digest_recorded`) and continues.
 *
 * Everything here is read from the log, never from a table row.
 */
import { createHash } from "node:crypto";
import type { EffectiveFactory } from "../model/types.js";
import { newEvent, type PayloadMap } from "./events.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import type { TaskHold } from "./hold-types.js";
import { rootRunId } from "./ids.js";
import type { Store } from "./store.js";

/** How many hex characters of a digest a person is shown. */
const SHORT = 12;

export const shortDigest = (digest: string): string => digest.slice(0, SHORT);

/**
 * `value` as JSON with the keys of every object sorted and no whitespace: the same data always
 * gives the same text, whatever order its keys were written in. Arrays keep their order.
 * `undefined` members are left out, as `JSON.stringify` does.
 */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    // A value that is not a plain object (a string, a number, null, an array) is written as it is.
    if (!(inner instanceof Object) || Array.isArray(inner)) return inner;
    return Object.fromEntries(
      Object.entries(inner).toSorted(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    );
  });
}

/**
 * What the digest covers: the resolved factory without its folder on this machine (`root`) and
 * without the raw tree it was read from (`loaded`), plus the scorer files, whose rubrics judge
 * the task. See docs/execution.md for what is in it and what is not.
 */
function digestedPart(factory: EffectiveFactory) {
  // By slug, as an object: the canonical form sorts its keys, whatever order the folder was read in.
  const scorers = Object.fromEntries(
    Object.entries(factory.loaded.scorers).map(([slug, file]) => [
      slug,
      { data: file.data, body: file.body },
    ]),
  );
  return {
    name: factory.name,
    description: factory.description,
    repositories: factory.repositories,
    codeForges: factory.codeForges,
    foreman: factory.foreman,
    workers: factory.workers,
    blueprint: factory.blueprint,
    ext: factory.ext,
    components: factory.components.map((c) => ({
      kind: c.kind,
      ref: c.ref,
      version: c.version,
    })),
    scorers,
  };
}

/** The SHA-256 of the canonical JSON of the factory's digested part, in hex. */
export function factoryDigest(factory: EffectiveFactory): string {
  return createHash("sha256")
    .update(canonicalJson(digestedPart(factory)))
    .digest("hex");
}

/** A change found and not accepted yet. */
interface PendingChange {
  from: string;
  to: string;
  reason: string;
}

/** The factory a task runs under, as its log says. */
export interface FactoryState {
  /** The digest the task runs under; absent for a task created before digests that no process has touched. */
  digest?: string;
  /** A change logged after the last acceptance and the task's last step, waiting for a person. */
  pending?: PendingChange;
}

/** The task's factory state, read from its log. */
export function factoryState(store: Store, taskId: string): FactoryState {
  const events = store.eventsOf(taskId, [
    "task.created",
    "factory.digest_recorded",
    "factory.accepted",
    "factory.changed",
  ]);
  const state: FactoryState = {};
  let pending: { seq: number; change: PendingChange } | undefined;
  for (const event of events) {
    switch (event.type) {
      case "task.created":
        if (event.payload.factoryDigest !== undefined)
          state.digest = event.payload.factoryDigest;
        break;
      case "factory.digest_recorded":
        state.digest = event.payload.digest;
        break;
      case "factory.accepted":
        state.digest = event.payload.digest;
        pending = undefined;
        break;
      case "factory.changed":
        pending = { seq: event.seq, change: { ...event.payload } };
        break;
    }
  }
  // A change the task continued past (the files went back to the task's digest) is not pending.
  if (
    pending !== undefined &&
    pending.seq > store.lastSeqOf(taskId, "step.committed")
  )
    state.pending = pending.change;
  return state;
}

/**
 * Where the task's factory was read from, from its `task.created` (D-ref-1); undefined for a
 * task created before the source was recorded.
 */
export function factorySource(
  store: Store,
  taskId: string,
): FactorySourceRecord | undefined {
  const [created] = store.eventsOf(taskId, ["task.created"]);
  return created?.type === "task.created"
    ? created.payload.factorySource
    : undefined;
}

/** The run stops because the factory changed since the task started. */
export class FactoryChangedError extends Error {
  readonly taskId: string;
  readonly from: string;
  readonly to: string;

  constructor(taskId: string, change: PendingChange) {
    super(change.reason);
    this.taskId = taskId;
    this.from = change.from;
    this.to = change.to;
  }
}

function changeReason(
  taskId: string,
  factory: string,
  from: string,
  to: string,
): string {
  return `task ${taskId}: the files of factory ${factory} changed since the task started (digest ${shortDigest(from)}, now ${shortDigest(to)}); it does not continue until a person accepts the change: ofs accept ${taskId} (or, for every task of the factory: ofs accept --all --factory ${factory})`;
}

/** The factory as the run would see it: the build of this process, and its files as they are now. */
interface BuiltFactory {
  name: string;
  /** The digest of the build this process runs the task on. */
  digest: string;
  /**
   * Reads the factory's files again (validation only) and returns their digest. Called only when
   * the build's digest is not the task's; absent, the build is taken to match the files.
   */
  fresh?: (() => Promise<string>) | undefined;
}

/**
 * The run stops because this process's build of the factory is older than its files, while the
 * task runs under the files as they are now (decision 260). Nothing is logged: the task
 * is fine; it runs on a build of the current files.
 */
export class StaleBuildError extends Error {
  readonly taskId: string;

  constructor(taskId: string, factory: string) {
    super(
      `task ${taskId} waits for a new build of factory ${factory}: this process built it before its files changed, and tasks still run on that build`,
    );
    this.taskId = taskId;
  }
}

/**
 * Before a run: compares the task's digest with the factory the run would use. When the build's
 * digest is not the task's, the files are read again first: if they are the task's, the build is
 * stale and the run stops with `StaleBuildError`, logging nothing; a task with no digest yet is
 * not recorded under a stale build either. Otherwise: records the digest of a task that has none,
 * returns when the digests agree, else logs `factory.changed` to the files' digest (unless the
 * last change logged already names it) and throws `FactoryChangedError`.
 */
export async function checkFactoryDigest(
  store: Store,
  taskId: string,
  factory: BuiltFactory,
): Promise<void> {
  let digest = factory.digest;
  if (
    factory.fresh !== undefined &&
    factoryState(store, taskId).digest !== digest
  ) {
    digest = await factory.fresh();
    if (digest !== factory.digest) {
      const task = factoryState(store, taskId).digest;
      if (task === undefined || task === digest)
        throw new StaleBuildError(taskId, factory.name);
    }
  }
  const change = store.transaction(() => {
    const state = factoryState(store, taskId);
    const context = { runId: rootRunId(taskId) };
    if (state.digest === undefined) {
      store.append(
        taskId,
        [newEvent("factory.digest_recorded", { digest, late: true })],
        context,
      );
      return undefined;
    }
    if (state.digest === digest) return undefined;
    if (state.pending?.to === digest) return state.pending;
    const payload: PayloadMap["factory.changed"] = {
      from: state.digest,
      to: digest,
      reason: changeReason(taskId, factory.name, state.digest, digest),
    };
    store.append(taskId, [newEvent("factory.changed", payload)], context);
    return payload;
  });
  if (change !== undefined) throw new FactoryChangedError(taskId, change);
}

/** A change waiting for a person, as a hold of `ofs show` and the API. */
export function factoryHolds({ pending }: FactoryState): TaskHold[] {
  if (pending === undefined) return [];
  return [
    {
      kind: "factory-changed",
      message: pending.reason,
      from: pending.from,
      to: pending.to,
    },
  ];
}
