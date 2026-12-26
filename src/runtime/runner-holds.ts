/**
 * What only a runner knows of a task that stands still, and how another process reads it.
 *
 * The start loop leaves a task alone for a while after an error, and all tasks of a factory it
 * cannot load. It writes these holds in its own row of `processes` (`machine.ts`), so they are gone
 * with the runner: the row is deleted when it stops, and a row whose process is dead or silent is
 * not read. That a task waits for a slot is in `runtime.db` already (`slots.ts`).
 */
import { z } from "zod";
import { FactoryCopyError, taskFactory } from "../exec/factory-copy.js";
import { factoryState } from "../exec/factory-digest.js";
import { localTime } from "../exec/limit-wait.js";
import { TERMINAL_STATUSES } from "../exec/store.js";
import type { MachineState } from "./machine.js";
import type { Halt, RuntimeProcessInfo } from "./machine-rows.js";
import type { locateTask } from "./records.js";
import { whyNot, type Hold, type WhyNot } from "./why-not.js";

export const taskKey = (factoryId: string, taskId: string): string =>
  `${factoryId}/${taskId}`;

/** What is set aside: the whole factory, or the tasks that run on one copy of its files. */
export const scope = (factoryId: string, files?: string): string =>
  files === undefined ? factoryId : `${factoryId}\n${files}`;

/** Everything a hold that keeps this task can be on. */
const keysOf = (factoryId: string, taskId: string, files?: string) => [
  taskKey(factoryId, taskId),
  scope(factoryId),
  scope(factoryId, files),
];

export const notLoaded = (why: string): string =>
  `its factory cannot be loaded: ${why}`;

/** The holds as they are written for other processes. */
const toldSchema = z.record(
  z.string(),
  z.object({ text: z.string(), until: z.number().exactOptional() }),
);

/** The holds of one start loop, by `taskKey` or `scope`. */
export class RunnerHolds {
  private readonly all = new Map<string, { until: number; text?: string }>();
  private readonly tell: (holds: string) => void;
  private told = "{}";

  constructor(tell: (holds: string) => void) {
    this.tell = tell;
  }

  /**
   * Leaves it alone until then; `Infinity`: as long as this process runs. Without a text no other
   * process is told. Returns whether the text is another than the last one for it.
   */
  set(key: string, until: number, text?: string): boolean {
    const changed = this.all.get(key)?.text !== text;
    this.all.set(key, text === undefined ? { until } : { until, text });
    return changed;
  }

  /** It is left alone no longer. */
  clear(key: string): void {
    this.all.delete(key);
  }

  /** The hold on exactly this key, while it lasts. */
  on(key: string): Hold | undefined {
    const kept = this.all.get(key);
    if (kept === undefined || kept.until <= Date.now()) return undefined;
    const hold: Hold = { is: "held" };
    if (kept.text !== undefined) hold.text = kept.text;
    if (Number.isFinite(kept.until)) hold.until = kept.until;
    return hold;
  }

  /** The hold that keeps the task, if one does. */
  of(factoryId: string, taskId: string, files?: string): Hold | undefined {
    for (const key of keysOf(factoryId, taskId, files)) {
      const hold = this.on(key);
      if (hold !== undefined) return hold;
    }
    return undefined;
  }

  /** Writes down the holds that last, when they are others than the last time. */
  publish(): void {
    const now: z.infer<typeof toldSchema> = {};
    for (const key of this.all.keys()) {
      const { text, until } = this.on(key) ?? {};
      if (text !== undefined)
        now[key] = until === undefined ? { text } : { text, until };
    }
    this.write(JSON.stringify(now));
  }

  private write(holds: string): void {
    if (holds === this.told) return;
    try {
      this.tell(holds);
      this.told = holds;
    } catch {
      // Another process holds the database: the next look writes them.
    }
  }

  /**
   * The runner starts nothing any more, so other processes read no hold. It keeps its holds: it may
   * be the runner again (`take-back.ts`), whose row then says nothing until the next `publish`.
   */
  end(): void {
    this.write("{}");
    this.told = "{}";
  }
}

/** What is set aside of a factory's queue: one task of it, by its key, or all of them. */
export const queueKey = (factoryId: string, key?: string): string =>
  taskKey(factoryId, key === undefined ? "queue" : `queue:${key}`);

/** The whole queue, while its tasks would only wait for an agent at its usage limit. */
export const queueLimitKey = (factoryId: string): string =>
  taskKey(factoryId, "queue limit");

/** Everything a hold that keeps a queued task can be on. */
export const queueKeys = (factoryId: string, key: string): string[] => [
  scope(factoryId),
  queueKey(factoryId),
  queueLimitKey(factoryId),
  queueKey(factoryId, key),
];

const readHolds = (holds: string | undefined): z.infer<typeof toldSchema> =>
  holds === undefined
    ? {}
    : (toldSchema.safeParse(JSON.parse(holds)).data ?? {});

/** Why a runner that is alive starts no task of any queue. */
const HALTED = {
  stopping: "the runner is stopping and starts no more tasks (ofs start)",
  older:
    "the runner is of a build from before the queue and starts nothing of it (ofs stop, then ofs start)",
} satisfies Record<Halt, string>;

/** What a runner that is alive holds back of a queue: all of it when it starts nothing. */
export function heldInQueue(
  { halt, holds }: Pick<RuntimeProcessInfo, "halt" | "holds">,
  factoryId: string,
  key: string,
): Hold | undefined {
  if (halt !== undefined) return { is: "held", text: HALTED[halt] };
  const told = readHolds(holds);
  const on = queueKeys(factoryId, key).find((one) => told[one] !== undefined);
  return on === undefined ? undefined : { is: "held", ...told[on] };
}

/** What the live runners say of a task: that it waits for a slot, or that `ofs start` holds it. */
function toldOf(
  machine: MachineState,
  factoryId: string,
  taskId: string,
  files: string | undefined,
): WhyNot | undefined {
  if (machine.waiting(factoryId).includes(taskId)) return { is: "slot" };
  const start = machine.runtimeProcess();
  if (start?.alive !== true) return undefined;
  const told = readHolds(start.holds);
  for (const key of keysOf(factoryId, taskId, files)) {
    const hold = told[key];
    if (hold !== undefined) return { is: "held", ...hold };
  }
  return undefined;
}

/**
 * Why a task that could go on by itself does not run now, for its `waiting:` line; undefined when
 * the task has a reason of its own (its record has the words for it), runs, ended, or nothing is
 * known.
 */
export function standsStill(
  machine: MachineState,
  { entry, store, task }: ReturnType<typeof locateTask>,
): string | undefined {
  if (TERMINAL_STATUSES.includes(task.status)) return undefined;
  /** Known without a runner: the copy of the factory's files the task runs on is not usable. */
  const noCopy = (): WhyNot | undefined => {
    try {
      taskFactory(store, task.id, entry.path);
      return undefined;
    } catch (error) {
      if (!(error instanceof FactoryCopyError)) throw error;
      return { is: "held", text: notLoaded(error.message) };
    }
  };
  const { digest } = factoryState(store, task.id);
  const why = whyNot(store, task.id, {
    runner: () => toldOf(machine, entry.id, task.id, digest) ?? noCopy(),
  });
  if (why.is === "slot") return "for a free slot";
  if (why.is !== "held" || why.text === undefined) return undefined;
  const text = why.text.replace(/\s*\n\s*/g, "; ");
  return why.until === undefined
    ? text
    : `${text}; ofs start looks at it again at ${localTime(why.until)}`;
}
