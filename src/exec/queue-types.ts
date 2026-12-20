/**
 * The machine's queues of heavy commands: the names, the limits and the types the executor, the
 * CLI and the queue itself share. Kept apart from `events.ts` (which reads `QueuePayloadMap`)
 * and importing nothing of the log, so there is no cycle. The queue itself is
 * `src/runtime/slot-queue.ts`; what it is for is in docs/execution.md.
 */

/** The queue a heavy command belongs to when nothing names another. */
export const DEFAULT_QUEUE = "heavy";

/** The value of `queue` that says a command is not heavy: it takes no slot and never waits. */
export const NO_QUEUE = "none";

/**
 * Slots of the `heavy` queue when the machine config declares none. A plain number, not read
 * from the machine's cores: the foreman tunes it on real runs (docs/config.md).
 */
const DEFAULT_QUEUE_LIMIT = 2;

/** Slots of a queue a factory names and the machine config does not declare (`ofs doctor` says so). */
export const UNDECLARED_QUEUE_LIMIT = 1;

/**
 * A slot held this long is reported by `ofs doctor` and in the line a waiting command logs, and
 * is never taken away: the runtime cannot know whether the command is still working.
 */
export const LONG_HOLD_MS = 4 * 60 * 60 * 1000;

/** A queue name: lower case letters, digits and `-`. `none` is reserved (see `NO_QUEUE`). */
export const QUEUE_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** The limit of each queue by name, as the machine config declares it (`limits.queues`). */
export type QueueLimits = Record<string, number>;

/** The limit of `queue` on this machine: the declared one, else the documented default. */
export function queueLimit(limits: QueueLimits, queue: string): number {
  return (
    limits[queue] ??
    (queue === DEFAULT_QUEUE ? DEFAULT_QUEUE_LIMIT : UNDECLARED_QUEUE_LIMIT)
  );
}

/** A slot of one queue held for too long, as the queue reports it (never taken away). */
export interface LongHold {
  /** What holds it, as the holder named itself. */
  label: string;
  heldMs: number;
}

/** Why a command has to wait: the queue, its limit, and how many commands are ahead of it. */
export interface QueueWait {
  queue: string;
  limit: number;
  /** Commands of the same queue that asked earlier and have no slot yet. */
  ahead: number;
  /** A slot of this queue held past `LONG_HOLD_MS`; absent when none is. */
  longHold?: LongHold;
}

/** A slot of a queue, held until `release` (which may be called more than once). */
export interface HeldSlot {
  queue: string;
  /** Milliseconds the command waited for the slot (0 when one was free at once). */
  waitedMs: number;
  release(): void;
}

/** What a caller asks the queue for. */
export interface SlotAsk {
  queue: string;
  /** What is waiting, in a few words: `ofs doctor` and a waiting command's log line show it. */
  label: string;
  factoryId?: string | undefined;
  taskId?: string | undefined;
  /** Called once, when the command has to wait because no slot is free. */
  onWaiting?: ((wait: QueueWait) => void) | undefined;
}

/**
 * The machine's queue of heavy commands. `src/runtime/slot-queue.ts` implements it over
 * `$OFS_HOME/runtime.db`, so every process of one home shares the slots; the executor takes it
 * as an option, so a test can hand it another one.
 */
export interface CommandQueue {
  /** Waits for a slot of `ask.queue`, first come first served. */
  take(ask: SlotAsk): Promise<HeldSlot>;
}

/** What waits for a slot in one command, as the events and the readers name it. */
interface SlotWaitFacts {
  queue: string;
  /** The check's name, `openIf <gate>`, or `command` for a command stage. */
  what: string;
  visit?: number;
  attempt?: number;
}

/** The command had to wait: written on its own before the wait, as `turn.started` is. */
interface SlotWaitingPayload extends SlotWaitFacts {
  limit: number;
  ahead: number;
  command: string;
  /** A slot of the queue held past `LONG_HOLD_MS` when the wait began; absent when none was. */
  longHold?: LongHold;
}

/** The command got its slot: written on its own, so the log says when the waiting ended. */
interface SlotTakenPayload extends SlotWaitFacts {
  waitedMs: number;
}

/** The payloads of this module's events, by type (part of `PayloadMap`). */
export interface QueuePayloadMap {
  "slot.waiting": SlotWaitingPayload;
  "slot.taken": SlotTakenPayload;
}

/**
 * A task whose command waits for a slot, as `ofs show`, `ofs tasks` and the control room's API
 * report it: read from the task's log, never from a row.
 */
export interface TaskSlotWait {
  queue: string;
  ahead: number;
  limit: number;
  /** The check, `openIf` command or command stage that waits. */
  what: string;
  /** ISO time the waiting began. */
  since: string;
  /** One sentence for a person: what waits, in which queue, and how many are ahead. */
  message: string;
}
