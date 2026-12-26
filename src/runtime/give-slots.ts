/**
 * The runner's loop hands out run slots here, at each look (`start.ts`): to the tasks that go first,
 * then to the benchmarks that have slots of their own, then factory by factory. Where a factory has
 * a queue in use, whose turn it is comes from there and the next queued task is started
 * (`queue-desk.ts`); any other factory's tasks ask in the order they were created.
 */
import { oneTryEach } from "../exec/limit-wait.js";
import { TERMINAL_STATUSES, type TaskRecord } from "../exec/store.js";
import { type LaneTurn, nextTurn } from "../queue/choose.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import type { BenchRunner } from "./bench-runner.js";
import type { RunLimits } from "./factory-slots.js";
import {
  type Desk,
  nextOf,
  type QueueDesk,
  type QueueLook,
} from "./queue-desk.js";
import { limitOfQueue } from "./queue-limit.js";
import { QueueChangedError, startQueued } from "./queue-start.js";
import {
  queueKey,
  queueKeys,
  queueLimitKey,
  type RunnerHolds,
  taskKey,
} from "./runner-holds.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";
import { slotRequestOf } from "./slot-request.js";
import type { SlotAsker, SlotRequest, WaitedSlot } from "./slots.js";
import type { WhyNot } from "./why-not.js";

/** A task that is to run, of its factory. */
export interface Startable {
  entry: RegisteredFactory;
  task: TaskRecord;
}

/** A task that could run now, if it had a slot. */
export type Ready = Startable & Desk;

/** What of the queue the loop keeps between two looks. */
export interface QueueSide {
  desk: QueueDesk;
  holds: RunnerHolds;
  /** How long a queued task that could not be started is left alone. */
  holdMs: number;
  log: (line: string) => void;
  /** Fetches the default branch, on which a task that others wait for is to land. */
  fetch: (at: Desk, config: MachineConfig, atOnce: boolean) => void;
  /** The tasks after whose end that was done at once. */
  fetched: Set<string>;
}

/** What `giveSlots` asks and changes of the loop. */
export interface SlotLoop {
  runtime: Runtime;
  asker: SlotAsker;
  bench: BenchRunner;
  config: MachineConfig;
  limits: RunLimits;
  /** Reads whether this runner was asked to stop. */
  look: () => void;
  stop: AbortSignal;
  held: (entry: RegisteredFactory, task: TaskRecord) => WhyNot | undefined;
  launch: (at: Startable, slot: WaitedSlot) => void;
  queue: QueueSide;
}

interface Ask extends Ready {
  request: SlotRequest;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** One look: it asks for the slots, and keeps which tasks got none. */
class Round {
  /** The tasks that wait for a slot, by `taskKey`. */
  readonly waits = new Set<string>();
  /** How many queued tasks could start, had they a slot. */
  left = 0;
  private readonly loop: SlotLoop;

  constructor(loop: SlotLoop) {
    this.loop = loop;
  }

  /** Whether this runner was asked to stop, read now. */
  get stopped(): boolean {
    this.loop.look();
    return this.loop.stop.aborted;
  }

  /** Starts the task when it gets a slot; else it waits for one. */
  ask({ entry, task, request }: Ask): boolean {
    const slot = this.loop.asker.tryAcquire(request);
    if (slot === undefined) this.waits.add(taskKey(entry.id, task.id));
    else this.loop.launch({ entry, task }, slot);
    return slot !== undefined;
  }

  /** In the order given, as far as there are slots. */
  askEach(asks: readonly Ask[]): void {
    for (const ask of asks) {
      if (this.stopped) return;
      // A run may have ended, or been set aside, while the list was read.
      if (this.loop.held(ask.entry, ask.task) === undefined) this.ask(ask);
    }
  }

  /** Gives the factory's free slots by its queue. */
  async askByQueue(at: Desk, own: readonly Ask[]): Promise<void> {
    const { desk } = this.loop.queue;
    const asks = new Map(own.map((ask) => [ask.task.id, ask]));
    /** The keys that were changed while they were started: once more, and then at the next look. */
    const changed = new Set<string>();
    while (!this.stopped) {
      const look = await this.read(at, asks);
      if (look === undefined) return this.askEach([...asks.values()]);
      // What was started is counted out: it waits, or has a slot.
      this.left = look.load.lanes.reduce(
        (sum, { ready, started }) => sum + ready.length - started.length,
        0,
      );
      const turn = nextTurn(look.load);
      const next = nextOf(look.load, turn);
      if (next === undefined || !desk.hasRoom(at, this.loop.config)) break;
      if (next.isKey) {
        if (this.stopped || turn === undefined || "other" in turn) break;
        if (!(await this.start(at, look, turn, next.id, changed))) break;
        continue;
      }
      const ask = asks.get(next.id);
      // Another process waits with it, and takes the slot.
      if (ask === undefined || !this.ask(ask)) break;
      asks.delete(next.id);
    }
    // It is not their turn: they wait in line, and ask for none.
    for (const ask of asks.values())
      this.ask({ ...ask, request: { ...ask.request, limit: 0 } });
  }

  /** The queue as it is now; undefined when it has no say, or cannot be read. */
  private async read(
    at: Desk,
    asks: Map<string, Ask>,
  ): Promise<QueueLook | undefined> {
    const { runtime, config, queue, held } = this.loop;
    const { entry, store } = at;
    for (const [id, { task }] of asks)
      if (held(entry, task) !== undefined) asks.delete(id);
    const others = runtime.machine
      .waiting(entry.id)
      .filter((id) => !asks.has(id))
      .flatMap((id) => store.getTask(id) ?? [])
      .filter((task) => held(entry, task) === undefined);
    const waiting = [...[...asks.values()].map(({ task }) => task), ...others]
      .toSorted((a, b) => a.createdAt - b.createdAt)
      .map(({ id }) => id);
    try {
      const stopped = queue.desk.stopFailing(at);
      if (stopped !== undefined)
        queue.log(`${entry.name}: the queue stopped by itself: ${stopped}`);
      await this.holdAtLimit(at);
      const look = await queue.desk.look(at, {
        config,
        waiting,
        held: (key) =>
          queueKeys(entry.id, key)
            .map((on) => queue.holds.on(on))
            .find((hold) => hold !== undefined),
      });
      if (look === undefined) return undefined;
      queue.desk.note(store, look);
      this.fetch(at, look);
      return look;
    } catch (error) {
      this.hold(at, undefined, `its queue cannot be read: ${messageOf(error)}`);
      return undefined;
    }
  }

  /** Holds the whole queue while its tasks would only join one that waits at a usage limit. */
  private async holdAtLimit(at: Desk): Promise<void> {
    const { runtime, queue } = this.loop;
    const { entry, store } = at;
    if (store.queue.version() === 0) return;
    const key = queueLimitKey(entry.id);
    const text = await limitOfQueue(runtime, at);
    if (text === undefined) queue.holds.clear(key);
    else if (queue.holds.set(key, Number.POSITIVE_INFINITY, text))
      queue.log(`${entry.name}: queue: ${text}`);
  }

  /** Has what queued tasks wait for looked up, at once when the task that does it just ended. */
  private fetch(at: Desk, look: QueueLook): void {
    const { config, queue } = this.loop;
    const awaited = queue.desk.awaited(look);
    if (awaited.size === 0) return;
    const ended = [...awaited.values()].filter((id) => {
      if (id === null || queue.fetched.has(id)) return false;
      const status = at.store.getTask(id)?.status;
      return status !== undefined && TERMINAL_STATUSES.includes(status);
    });
    for (const id of ended) if (id !== null) queue.fetched.add(id);
    queue.fetch(at, config, ended.length > 0);
  }

  /** Starts the queued task and asks for its slot. False when the look is over. */
  private async start(
    at: Desk,
    look: QueueLook,
    turn: LaneTurn,
    key: string,
    changed: Set<string>,
  ): Promise<boolean> {
    const { runtime, queue, limits } = this.loop;
    const { entry, store } = at;
    try {
      const task = await startQueued(runtime, at, look, { turn, key });
      const from = turn.lane.name === null ? "" : ` from ${turn.lane.name}`;
      queue.log(`${entry.name} ${task.id} started for ${key}${from}`);
      const request = slotRequestOf(entry, store, task.id, limits);
      // Asked to stop meanwhile: the next runner finds the task, which waits.
      return !this.stopped && this.ask({ ...at, task, request });
    } catch (error) {
      if (error instanceof QueueChangedError) {
        if (changed.has(key)) return false;
        changed.add(key);
        return true;
      }
      const whole = error instanceof FactoryNotRunnableError;
      const text = `it could not be started: ${messageOf(error)}`;
      this.hold(at, whole ? undefined : key, text);
      return true;
    }
  }

  /** Leaves a queued task, or all of them, alone for a while; the reason is logged when it is new. */
  private hold({ entry }: Desk, key: string | undefined, text: string): void {
    const { holds, holdMs, log } = this.loop.queue;
    if (holds.set(queueKey(entry.id, key), Date.now() + holdMs, text))
      log(`${entry.name}: ${key ?? "queue"}: ${text}`);
  }
}

/**
 * Gives the free slots, and starts each task that gets one. Returns how many still wait for one,
 * those of a queue that were not started among them.
 */
export async function giveSlots(
  desks: readonly Desk[],
  ready: readonly Ready[],
  loop: SlotLoop,
): Promise<number> {
  const asks = oneTryEach(ready).map((one) => ({
    ...one,
    request: slotRequestOf(one.entry, one.store, one.task.id, loop.limits),
  }));
  const round = new Round(loop);
  round.askEach(asks.filter(({ request }) => request.urgent === true));
  loop.bench.keptSlots(loop.limits);
  let left = 0;
  for (const desk of desks) {
    if (round.stopped) break;
    round.left = 0;
    await round.askByQueue(
      desk,
      asks.filter(
        ({ entry, request }) =>
          entry.id === desk.entry.id && request.urgent !== true,
      ),
    );
    left += round.left;
  }
  // A task that is not ready any more (cancelled, run by another process) keeps no place.
  loop.asker.keep(round.waits);
  return round.waits.size + left;
}
