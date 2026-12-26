/**
 * Who may take a run slot of the machine, in `runtime.db` beside the slots themselves
 * (`machine.ts`): the machine's limit, a factory's share, and the tasks that go first.
 *
 * A task goes first when the automation that started it says so (`x-ofs.poll.urgent`), which its
 * `task.created` records, and also when it asks for the step an answered gate released or for the
 * next run of a command stage that waited. While such a task waits for a slot it has a row in
 * `urgent_waiters`, so that every process that asks for another task leaves it the slot it could
 * take; among themselves they go in the order in which they began to wait. A task that goes first
 * by its automation has a row in `urgent_slots` while it holds a slot, by which the work pool knows
 * its commands (`work-pool.ts`): no command says so of itself.
 *
 * A trial of a benchmark goes last: it takes a slot only when no task waits for one it could take.
 * So a task that waits, in whatever process, has a row too (`waiters`), which trials alone look at.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { limitWaitOf } from "../exec/limit-wait.js";
import type { Store } from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";

/** Tables of their own, so a `runtime.db` an older version made needs no change. */
export const QUEUE_TABLES = `
  CREATE TABLE IF NOT EXISTS urgent_waiters (
    asker TEXT NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL, pid INTEGER NOT NULL,
    share INTEGER, heartbeat_at INTEGER NOT NULL, PRIMARY KEY (asker, factory_id, task_id));
  CREATE TABLE IF NOT EXISTS waiters (
    asker TEXT NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL, pid INTEGER NOT NULL,
    share INTEGER, heartbeat_at INTEGER NOT NULL, PRIMARY KEY (asker, factory_id, task_id));
  CREATE TABLE IF NOT EXISTS urgent_slots (owner TEXT PRIMARY KEY, task_id TEXT NOT NULL);
`;

/** A request for a run slot: the task, the machine's limit and the factory's share of it. */
export interface SlotRequest {
  factoryId: string;
  taskId: string;
  limit: number;
  share?: number;
  /** The task goes before every one that is not urgent, and after the urgent ones that wait longer. */
  urgent?: boolean;
  /** `urgent` is for the slot alone: the task's commands take their turn in the work pool. */
  slotOnly?: boolean;
  /** A benchmark's trial, which leaves a slot for every task that waits. */
  last?: boolean;
}

/** Whether the automation that started the task lets it go first, as its `task.created` says. */
function goesFirst(store: Store, taskId: string): boolean {
  return store
    .eventsOf(taskId, ["task.created"])
    .some(
      (e) => e.type === "task.created" && e.payload.trigger?.urgent === true,
    );
}

/** What releases a step of a task, and what shows that the step ran or that none is left. */
const RELEASE_EVENTS = [
  "gate.answered",
  "turn.completed",
  "command.started",
  "task.completed",
  "task.failed",
  "task.cancelled",
] as const;

/**
 * Whether the task's next step is the one an answered gate released: since the answer no stage had
 * its turn or its command. It is read from the log, so a runner that stopped in between changes
 * nothing. The turns that choose an edge or write a title are no step of a stage.
 */
function releasedByGate(store: Store, taskId: string): boolean {
  const last = store
    .eventsOf(taskId, RELEASE_EVENTS)
    .findLast((e) => e.type !== "turn.completed" || e.payload.kind === "stage");
  return last?.type === "gate.answered";
}

/** Whether the task waited to run the command of its stage again, and not for a usage limit. */
function runsCommandAgain(store: Store, taskId: string): boolean {
  const task = store.getTask(taskId);
  return (
    task?.status === "waiting_retry" && limitWaitOf(store, task) === undefined
  );
}

/** The request for a slot for one task of `entry`, under the machine's limits as they are now. */
export function slotRequestOf(
  entry: RegisteredFactory,
  store: Store,
  taskId: string,
  limits: MachineConfig["limits"],
): SlotRequest {
  const request: SlotRequest = {
    factoryId: entry.id,
    taskId,
    limit: limits.parallelRuns,
    urgent: goesFirst(store, taskId),
  };
  if (
    request.urgent !== true &&
    (runsCommandAgain(store, taskId) || releasedByGate(store, taskId))
  ) {
    request.urgent = true;
    request.slotOnly = true;
  }
  const share = shareOf(entry, limits);
  if (share !== undefined) request.share = share;
  return request;
}

/** How many of the machine's slots the factory may have; undefined: all of them. */
export const shareOf = (
  entry: RegisteredFactory,
  limits: MachineConfig["limits"],
): number | undefined =>
  limits.factories[entry.id] ?? limits.factories[entry.name];

/** A task that waits for a slot, with its factory's share. */
type Waiter = Pick<SlotRequest, "factoryId" | "share">;

/**
 * Whether the task of `ask` may take a slot now. `held` names the factory of each slot in use, and
 * `waiting` the tasks that go before it. It leaves a slot for each of those that could take it: one
 * whose factory's share is used up could not, and holds nobody back.
 */
function mayTakeSlot(
  held: readonly string[],
  waiting: readonly Waiter[],
  ask: SlotRequest,
): boolean {
  const usedBy = (factoryId: string): number =>
    held.filter((id) => id === factoryId).length;
  const kept = new Map<string, number>();
  for (const { factoryId, share } of waiting) {
    const already = kept.get(factoryId) ?? 0;
    if (share === undefined || usedBy(factoryId) + already < share)
      kept.set(factoryId, already + 1);
  }
  const all = [...kept.values()].reduce((sum, n) => sum + n, 0);
  if (held.length + all >= ask.limit) return false;
  const own = usedBy(ask.factoryId) + (kept.get(ask.factoryId) ?? 0);
  return ask.share === undefined || own < ask.share;
}

const slotRows = z.array(
  z.object({
    owner: z.string(),
    pid: z.number(),
    factory_id: z.string(),
    task_id: z.string(),
    heartbeat_at: z.number(),
  }),
);

const waiterRows = z.array(
  z.object({
    asker: z.string(),
    pid: z.number(),
    factory_id: z.string(),
    task_id: z.string(),
    share: z.number().nullable(),
    heartbeat_at: z.number(),
  }),
);

/** Whether the process of a row is gone or silent. */
type Stale = (pid: number, heartbeatAt: number) => boolean;

/** The slots in use; those of a process that is gone or silent are freed. */
function liveSlots(
  db: DatabaseSync,
  stale: Stale,
): { factoryId: string; taskId: string }[] {
  const rows = slotRows.parse(
    db
      .prepare(
        "SELECT owner, pid, factory_id, task_id, heartbeat_at FROM slots",
      )
      .all(),
  );
  const live: { factoryId: string; taskId: string }[] = [];
  for (const row of rows)
    if (stale(row.pid, row.heartbeat_at))
      db.prepare("DELETE FROM slots WHERE owner = ?").run(row.owner);
    else live.push({ factoryId: row.factory_id, taskId: row.task_id });
  db.exec(
    "DELETE FROM urgent_slots WHERE owner NOT IN (SELECT owner FROM slots)",
  );
  return live;
}

/** Who waits: the urgent tasks, or the others. */
type Queue = "urgent_waiters" | "waiters";

/**
 * The tasks of a queue, each once, the one that began to wait first at the head: a row keeps its
 * `rowid` as long as its task waits. The rows of a process that is gone or silent go.
 */
function waitersIn(
  db: DatabaseSync,
  queue: Queue,
  stale: Stale,
): [string, Waiter][] {
  const out = new Map<string, Waiter>();
  const rows = waiterRows.parse(
    db.prepare(`SELECT * FROM ${queue} ORDER BY rowid`).all(),
  );
  for (const row of rows) {
    const factoryId = row.factory_id;
    const taskId = row.task_id;
    if (stale(row.pid, row.heartbeat_at)) {
      leaveQueue(db, row.asker, { factoryId, taskId });
      continue;
    }
    const waiter: Waiter = { factoryId };
    if (row.share !== null) waiter.share = row.share;
    out.set(keyOf({ factoryId, taskId }), waiter);
  }
  return [...out];
}

/** Whether a live process waits for a slot for the task. Reads only. */
export function waitsForSlot(
  db: DatabaseSync,
  { factoryId, taskId }: Pick<SlotRequest, "factoryId" | "taskId">,
  stale: Stale,
): boolean {
  const rows = db
    .prepare(
      `SELECT * FROM (SELECT * FROM urgent_waiters UNION ALL SELECT * FROM waiters)
        WHERE factory_id = ? AND task_id = ?`,
    )
    .all(factoryId, taskId);
  return waiterRows
    .parse(rows)
    .some((row) => !stale(row.pid, row.heartbeat_at));
}

const keyOf = ({
  factoryId,
  taskId,
}: Pick<SlotRequest, "factoryId" | "taskId">): string =>
  `${factoryId}/${taskId}`;

/** The tasks that wait and go before the one of `request`. */
function goingBefore(
  db: DatabaseSync,
  request: SlotRequest,
  stale: Stale,
): Map<string, Waiter> {
  const urgent = waitersIn(db, "urgent_waiters", stale);
  if (request.urgent === true) {
    const own = urgent.findIndex(([key]) => key === keyOf(request));
    return new Map(own === -1 ? urgent : urgent.slice(0, own));
  }
  if (request.last !== true) return new Map(urgent);
  return new Map([...waitersIn(db, "waiters", stale), ...urgent]);
}

/** One ask for a slot: `owner` names the slot if it is given, `asker` who waits if it is not. */
interface SlotAsk {
  request: SlotRequest;
  owner: string;
  asker: string | undefined;
  now: number;
  stale: Stale;
}

/**
 * Takes a slot when the task may have one and says whether it did. A task that may not is written
 * down as waiting, with this ask as its heartbeat; a trial is not, since nobody leaves it one.
 * Inside a transaction.
 */
export function takeSlot(db: DatabaseSync, ask: SlotAsk): boolean {
  const { request, asker, now } = ask;
  const { factoryId, taskId } = request;
  const held = liveSlots(db, ask.stale);
  const waiting = goingBefore(db, request, ask.stale);
  // One that another process runs by now keeps no slot from the others, whoever still asks for it.
  for (const slot of held) waiting.delete(keyOf(slot));
  // Nor does the task itself, when another process waits with it.
  waiting.delete(keyOf(request));
  const free = mayTakeSlot(
    held.map((slot) => slot.factoryId),
    [...waiting.values()],
    request,
  );
  if (!free) {
    if (request.last !== true && asker !== undefined)
      joinQueue(db, asker, request, now);
    return false;
  }
  if (asker !== undefined) leaveQueue(db, asker, request);
  db.prepare(
    "INSERT INTO slots (owner, pid, factory_id, task_id, acquired_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(ask.owner, process.pid, factoryId, taskId, now, now);
  if (request.urgent === true && request.slotOnly !== true)
    db.prepare("INSERT INTO urgent_slots (owner, task_id) VALUES (?, ?)").run(
      ask.owner,
      taskId,
    );
  return true;
}

/** Writes the task down as waiting. One that waits already keeps its place; it has one in one queue. */
function joinQueue(
  db: DatabaseSync,
  asker: string,
  request: SlotRequest,
  now: number,
): void {
  const { factoryId, taskId, share = null } = request;
  const queues: [Queue, Queue] =
    request.urgent === true
      ? ["urgent_waiters", "waiters"]
      : ["waiters", "urgent_waiters"];
  const [queue, other] = queues;
  leave(db, other, asker, request);
  db.prepare(
    `INSERT INTO ${queue} (asker, factory_id, task_id, pid, share, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (asker, factory_id, task_id) DO UPDATE SET share = excluded.share, heartbeat_at = excluded.heartbeat_at`,
  ).run(asker, factoryId, taskId, process.pid, share, now);
}

function leave(
  db: DatabaseSync,
  queue: Queue,
  asker: string,
  { factoryId, taskId }: Pick<SlotRequest, "factoryId" | "taskId">,
): void {
  db.prepare(
    `DELETE FROM ${queue} WHERE asker = ? AND factory_id = ? AND task_id = ?`,
  ).run(asker, factoryId, taskId);
}

/** The task no longer waits for a slot in the name of `asker`. */
export function leaveQueue(
  db: DatabaseSync,
  asker: string,
  task: Pick<SlotRequest, "factoryId" | "taskId">,
): void {
  leave(db, "urgent_waiters", asker, task);
  leave(db, "waiters", asker, task);
}

/** The slot `owner` is given back. Inside a transaction. */
export function freeSlot(db: DatabaseSync, owner: string): void {
  db.prepare("DELETE FROM slots WHERE owner = ?").run(owner);
  db.prepare("DELETE FROM urgent_slots WHERE owner = ?").run(owner);
}

/**
 * The tasks that hold a run slot and whose commands go first in the work pool: those that go first,
 * but for the slot alone (`slotOnly`). A slot of a process that is gone or silent does not count,
 * though nobody has freed it yet. None in a database without the two tables: the pool may have made
 * it before any task ran.
 */
export function urgentTasks(
  db: DatabaseSync,
  stale: Stale,
): ReadonlySet<string> {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('slots', 'urgent_slots')",
    )
    .all();
  if (tables.length < 2) return new Set();
  const rows = slotRows.parse(
    db
      .prepare(
        "SELECT owner, pid, factory_id, task_id, heartbeat_at FROM slots WHERE owner IN (SELECT owner FROM urgent_slots)",
      )
      .all(),
  );
  return new Set(
    rows
      .filter((row) => !stale(row.pid, row.heartbeat_at))
      .map((row) => row.task_id),
  );
}

/** A slot, with how long the task waited for it: absent when the first ask was given one. */
export interface WaitedSlot {
  release(): void;
  waitedMs?: number;
}

/** What `SlotAsker` asks of the machine (`MachineState`). */
interface SlotSource {
  readonly now: () => number;
  tryAcquireSlot(
    request: SlotRequest,
    asker?: string,
  ): { release(): void } | undefined;
  leaveSlotQueue(asker: string, request: SlotRequest): void;
}

/**
 * One process's asks for run slots, for tasks it asks for again until each is given one. It knows
 * since when each waits, and gives up the place of one it stops asking for.
 */
export class SlotAsker {
  private readonly machine: SlotSource;
  private readonly id = randomUUID();
  private readonly waits = new Map<
    string,
    { since: number; request: SlotRequest }
  >();

  constructor(machine: SlotSource) {
    this.machine = machine;
  }

  /** A slot for the task when it may have one now. */
  tryAcquire(request: SlotRequest): WaitedSlot | undefined {
    const key = keyOf(request);
    const wait = this.waits.get(key);
    const askedAt = this.machine.now();
    const held = this.machine.tryAcquireSlot(request, this.id);
    if (held === undefined) {
      this.waits.set(key, { since: wait?.since ?? askedAt, request });
      return undefined;
    }
    this.waits.delete(key);
    const slot: WaitedSlot = { release: () => held.release() };
    if (wait !== undefined)
      slot.waitedMs = Math.max(0, this.machine.now() - wait.since);
    return slot;
  }

  /** Forgets every task that waits and is not one of `keys` (`<factory id>/<task id>`). */
  keep(keys: ReadonlySet<string>): void {
    for (const [key, { request }] of this.waits) {
      if (keys.has(key)) continue;
      this.waits.delete(key);
      if (request.last !== true) this.machine.leaveSlotQueue(this.id, request);
    }
  }

  /** Asks for nothing any more. */
  end(): void {
    this.keep(new Set());
  }
}
