/**
 * What the queue of a factory says of the next free slot (docs/queue.md): the runner asks here
 * whose turn it is (`queue-start.ts` has the start), and a task that is run by hand asks whether
 * the turn is its own. The rule is in `src/queue/choose.ts`.
 */
import { isDeepStrictEqual } from "node:util";
import type { Store } from "../exec/store.js";
import { nextTurn, owedSince, type Turn } from "../queue/choose.js";
import { type Facts, observe, tasksIn } from "../queue/facts.js";
import { isInUse, loadOf, type QueueLoad, waitsOf } from "../queue/load.js";
import { type Fields, fieldsOf, type Queue, queueOf } from "../queue/model.js";
import { MovedReader } from "../queue/moved.js";
import { factsFrom, LandedReader } from "../queue/read-facts.js";
import { noteFacts, stopQueue } from "../queue/write.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { runLimits, slotsAsked } from "./factory-slots.js";
import { heldInQueue } from "./runner-holds.js";
import type { Runtime } from "./runtime.js";
import { hasFreeSlot } from "./slots.js";
import type { WhyNot } from "./why-not.js";

/** A factory with its open store. */
export interface Desk {
  entry: RegisteredFactory;
  store: Store;
}

export interface QueueLook {
  queue: Queue;
  facts: Facts;
  load: QueueLoad;
}

/** What a look is asked with. */
interface Asked {
  config: MachineConfig;
  /** The factory's tasks that wait for a slot, in the order they are to get one. */
  waiting: readonly string[];
  held: (key: string) => WhyNot | undefined;
}

export class QueueDesk {
  private readonly runtime: Runtime;
  private readonly git = new Map<
    string,
    { landed: LandedReader; moved: MovedReader }
  >();
  private readonly fields = new Map<
    string,
    { version: number; fields: Fields }
  >();
  /** The version of the queue and the last event `stopFailing` looked at, by the factory. */
  private readonly judged = new Map<string, string>();
  private readonly tasks = new Map<
    string,
    { seq: number; tasks: ReturnType<typeof tasksIn> }
  >();

  constructor(runtime: Runtime) {
    this.runtime = runtime;
  }

  /**
   * The queue with what could start, or undefined while it has no say (`isInUse`). Throws when git
   * cannot say what landed: a task whose work is done must not begin again.
   */
  async look(
    { entry, store }: Desk,
    { config, waiting, held }: Asked,
  ): Promise<QueueLook | undefined> {
    const fields = this.fieldsOf(entry, store);
    if (fields.size === 0) return undefined;
    if (!isInUse(queueOf(fields))) return undefined;
    const readers = this.git.get(entry.id) ?? {
      landed: new LandedReader(),
      moved: new MovedReader(),
    };
    this.git.set(entry.id, readers);
    const at = await readers.landed.read(entry);
    const limits = runLimits(config, (one) => this.runtime.store(one));
    const facts: Facts = {
      ...factsFrom(at.landed, { entry, store: undefined, limits }),
      ...(await readers.moved.read(at, store)),
      ...this.tasksOf(entry, store),
    };
    const queue = queueOf(fields, facts.slots);
    observe(queue, facts);
    if (!isInUse(queue)) return undefined;
    const running = this.runtime.machine
      .slots()
      .filter(({ factoryId }) => factoryId === entry.id)
      .map(({ taskId }) => taskId);
    const load = loadOf(queue, facts, store, { running, waiting, held });
    return { queue, facts, load };
  }

  /** Writes down what the look found, and since when each lane is owed a slot. The runner's alone. */
  note(store: Store, { queue, facts, load }: QueueLook): void {
    const before = queueOf(fieldsOf(store.queue.fields()), facts.slots);
    const found = [...queue.tasks].some(
      ([key, { state, taskId }]) =>
        before.tasks.get(key)?.state !== state ||
        before.tasks.get(key)?.taskId !== taskId,
    );
    if (found)
      store.transaction(() =>
        noteFacts({ store, facts: { ...facts, ...tasksIn(store) } }),
      );
    const now = owedSince(load.lanes, store.now());
    for (const lane of load.lanes) lane.since = now.get(lane.id);
    if (!isDeepStrictEqual(now, store.queue.owed()))
      store.transaction(() => store.queue.setOwed(now));
  }

  /**
   * Stops the queue when the tasks it started last failed soon after their start; gives the reason
   * when it did. The runner's alone.
   */
  stopFailing({ entry, store }: Desk): string | undefined {
    const at = `${store.queue.version()} ${store.maxSeq()}`;
    // Only a new event can be a failure, and only a change can end a pause.
    if (this.judged.get(entry.id) === at) return undefined;
    const why = stopQueue(store);
    this.judged.set(entry.id, at);
    return why;
  }

  /** Whether a slot is free for the factory, by what every process of the machine holds. */
  hasRoom({ entry, store }: Desk, config: MachineConfig): boolean {
    const limits = runLimits(config, (one) => this.runtime.store(one));
    const asked = slotsAsked(entry, store, limits);
    return hasFreeSlot(asked, this.runtime.machine.slots());
  }

  /**
   * Whether it is the turn of this task, which a process of its own runs (`ofs run`). Without a
   * runner that starts queued tasks none of them does, so it waits for none of that.
   */
  async isTurnOf(
    desk: Desk,
    taskId: string,
    config: MachineConfig,
  ): Promise<boolean> {
    const { machine } = this.runtime;
    const { entry, store } = desk;
    const others = machine.waiting(entry.id).filter((id) => id !== taskId);
    const waiting = [...others, taskId];
    const rows = new Map(
      waiting.map((id) => [id, store.getTask(id)?.createdAt ?? 0]),
    );
    const runner = machine.runtimeProcess();
    const held = (key: string): WhyNot | undefined =>
      runner?.alive === true
        ? heldInQueue(runner, entry.id, key)
        : { is: "held" };
    const look = await this.look(desk, {
      config,
      waiting: waiting.toSorted(
        (a, b) => (rows.get(a) ?? 0) - (rows.get(b) ?? 0),
      ),
      held,
    });
    if (look === undefined) return true;
    return nextOf(look.load, nextTurn(look.load))?.id === taskId;
  }

  /** The keys that queued tasks wait for, each with the task that has done its part of it. */
  awaited({ queue, facts }: QueueLook): Map<string, string | null> {
    const keys = queue.lanes.flatMap(({ tasks }) =>
      tasks.flatMap((key) => {
        const task = queue.tasks.get(key);
        return task?.state === "queued" ? waitsOf(queue, facts, task) : [];
      }),
    );
    return new Map(
      keys.map((key) => [key, queue.tasks.get(key)?.taskId ?? null]),
    );
  }

  private fieldsOf(entry: RegisteredFactory, store: Store): Fields {
    const version = store.queue.version();
    const known = this.fields.get(entry.id);
    if (known?.version === version) return known.fields;
    const fields = fieldsOf(store.queue.fields());
    this.fields.set(entry.id, { version, fields });
    return fields;
  }

  private tasksOf(
    entry: RegisteredFactory,
    store: Store,
  ): ReturnType<typeof tasksIn> {
    const seq = store.maxSeq();
    const known = this.tasks.get(entry.id);
    if (known?.seq === seq) return known.tasks;
    const tasks = tasksIn(store);
    this.tasks.set(entry.id, { seq, tasks });
    return tasks;
  }
}

/** Whose turn it is, by name: a task that waits for a slot, or a key that was not started. */
export function nextOf(
  load: QueueLoad,
  turn: Turn | undefined,
): { id: string; isKey: boolean } | undefined {
  if (turn === undefined) return undefined;
  if ("other" in turn) {
    const [id] = load.others[turn.other];
    return id === undefined ? undefined : { id, isKey: false };
  }
  const lane = load.lanes.find(({ id }) => id === turn.lane.id);
  const [id] = turn.lane.ready;
  return id === undefined || lane === undefined
    ? undefined
    : { id, isKey: lane.started.length === 0 };
}
