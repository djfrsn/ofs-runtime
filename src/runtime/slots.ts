/**
 * Who may take a run slot of the machine, in `runtime.db` beside the slots themselves
 * (`machine.ts`): the number of the task's factory, or the limit the factories without one share
 * (`factory-slots.ts`), the number of the machine, and the tasks that go first. Whose turn it is among the lanes of a queue is
 * asked before (`queue-desk.ts`).
 *
 * The slots a factory keeps for repairs are given to a task that goes first by its automation, and to
 * no other.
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
import type { SlotsAsked } from "./factory-slots.js";

/** A request for a run slot: the task, and what its factory may have. */
export interface SlotRequest extends SlotsAsked {
  factoryId: string;
  taskId: string;
  /** The task goes before every one that is not urgent, and after the urgent ones that wait longer. */
  urgent?: boolean;
  /** `urgent` is for the slot alone: the task's commands take their turn in the work pool. */
  slotOnly?: boolean;
  /** A benchmark's trial, which leaves a slot for every task that waits. */
  last?: boolean;
}

/** Whether what is in use leaves a slot for the one that asks. */
export function hasFreeSlot(
  {
    limit,
    counts = () => true,
    machine = Infinity,
  }: Pick<SlotsAsked, "limit" | "counts" | "machine">,
  held: readonly { factoryId: string }[],
): boolean {
  const counted = held.filter(({ factoryId }) => counts(factoryId));
  return held.length < machine && counted.length < limit;
}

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

/** The tasks that wait for a slot, each once, those that go first before the others. Reads only. */
export function waitingIn(
  db: DatabaseSync,
  stale: Stale,
): { factoryId: string; taskId: string }[] {
  const rows = (["urgent_waiters", "waiters"] as const).flatMap((queue) =>
    db.prepare(`SELECT * FROM ${queue} ORDER BY rowid`).all(),
  );
  const live = waiterRows
    .parse(rows)
    .filter((row) => !stale(row.pid, row.heartbeat_at))
    .map((row) => ({ factoryId: row.factory_id, taskId: row.task_id }));
  return [...new Map(live.map((one) => [keyOf(one), one])).values()];
}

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

/** A task that goes first by its automation. The trial of a benchmark has its run's name in front. */
const isRepair = ({ urgent, slotOnly, taskId }: SlotRequest): boolean =>
  urgent === true && slotOnly !== true && !taskId.includes("/");

/** The slots of the factory's own that are kept for a repair and that none uses. */
function keptForRepairs(
  db: DatabaseSync,
  { keep = 0, factoryId }: SlotRequest,
): number {
  if (keep === 0) return 0;
  const { held } = z.object({ held: z.number() }).parse(
    db
      .prepare(
        `SELECT COUNT(*) AS held FROM slots WHERE factory_id = ? AND task_id NOT LIKE '%/%'
             AND owner IN (SELECT owner FROM urgent_slots)`,
      )
      .get(factoryId),
  );
  return Math.max(0, keep - held);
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
  const { counts = () => true } = request;
  const inUse = liveSlots(db, ask.stale);
  const held = inUse.filter((slot) => counts(slot.factoryId));
  const kept = keptForRepairs(db, request);
  const repair = isRepair(request);
  // Nobody who waits could take the slot that is kept for a repair.
  const waiting =
    repair && kept > 0
      ? new Map<string, Waiter>()
      : goingBefore(db, request, ask.stale);
  for (const [key, { factoryId: of }] of waiting)
    if (!counts(of)) waiting.delete(key);
  // One that another process runs by now keeps no slot from the others, whoever still asks for it.
  for (const slot of held) waiting.delete(keyOf(slot));
  // Nor does the task itself, when another process waits with it.
  waiting.delete(keyOf(request));
  const free =
    hasFreeSlot(request, inUse) &&
    mayTakeSlot(
      held.map((slot) => slot.factoryId),
      [...waiting.values()],
      repair ? request : { ...request, limit: request.limit - kept },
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
    // As a trial that goes last it is in no line, so it gives up the place it had in one.
    if (
      request.last === true &&
      wait !== undefined &&
      wait.request.last !== true
    )
      this.machine.leaveSlotQueue(this.id, wait.request);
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
