/**
 * The work pool as the executor sees it (docs/design/work-pool.md): a command asks for units,
 * waits until they are free, runs, and says what it cost. The pool itself is the machine's
 * (`src/runtime/work-pool.ts`) and is handed in; an executor without one runs every command at
 * once, as before.
 */
import { z } from "zod";
import { isObject } from "../load/json.js";
import type { TurnLimits } from "../model/types.js";
import type { CommandResult } from "./commands.js";
import { newEvent, type EventContext, type NewEvent } from "./events.js";

/** How many units a command asks for: a count, or the whole pool. `0`: not through the pool. */
export type Weight = number | "all";

/** The variable a command under the pool is given: the units it was granted (1196). */
export const UNITS_ENV = "OFS_UNITS";

/** One command that holds units, as a waiter is told about it. */
export interface WorkHolder {
  /** What runs: `check checkpoint`, `stage land`, or the words of an `ofs exec` command. */
  label: string;
  /** The task it runs for; absent for a command in a shell of no task. */
  taskId?: string;
  units: number;
}

/** What a command asks of the pool. */
export interface WorkAsk {
  kind: "check" | "command" | "exec";
  /** What a person reads: `check checkpoint`. */
  label: string;
  /** The key its measurements are kept under; the same for every run of the same command. */
  key: string;
  weight: Weight;
  factoryId?: string;
  taskId?: string;
}

/** What a finished command cost. */
export interface WorkCost {
  wallMs: number;
  cpuMs?: number;
  exitCode: number | null;
}

/** Units a command holds until it calls `done`. */
export interface WorkHeld {
  units: number;
  /** The pool's size when the units were granted. */
  size: number;
  /** How long the command waited; 0 when the units were free. */
  waitedMs: number;
  /** What held the pool when the command had to wait; empty when it did not. */
  behind: WorkHolder[];
  /** Gives the units back, with what the command cost when it ran to an end. */
  done(cost?: WorkCost): void;
}

/** A wait the pool keeps for the task it was in, until the task's log has it (`work.waited`). */
export interface WorkWait {
  kind: WorkAsk["kind"];
  label: string;
  /** The units it was granted; 0 for a command that gave its place up. */
  units: number;
  size: number;
  /** Clock ms at which the wait began. */
  startedAt: number;
  waitedMs: number;
  behind: WorkHolder[];
}

export interface WorkGate {
  /** Resolves when the units are held. Rejects with the signal's reason when it is aborted. */
  enter(ask: WorkAsk, signal?: AbortSignal): Promise<WorkHeld>;
  /** Milliseconds since `since` that commands of this task spent waiting for units. */
  waitedSince(taskId: string, since: number): number;
  /**
   * The waits of this task that no step of it reports: of the `ofs exec` commands in it, and of
   * what gave its place up. Those the log has already are among them.
   */
  waits(taskId: string): Promise<readonly WorkWait[]>;
}

const wholeNumber = z.number().int().min(0);

/** A declared weight as the factory wrote it: a whole number from 0, or `all`. Else undefined. */
export function readWeight(value: unknown): Weight | undefined {
  if (value === "all") return "all";
  const whole = wholeNumber.safeParse(value);
  return whole.success ? whole.data : undefined;
}

/**
 * The weight a stage declares (1193): of its check number `check`, or without one of
 * its command (`x-ofs.run`). Left out, and for anything `ofs validate` would refuse, 1.
 */
export function declaredWeight(ext: unknown, check?: number): Weight {
  const x = isObject(ext) ? ext["x-ofs"] : undefined;
  if (!isObject(x)) return 1;
  const checks = x["checks"];
  const entry: unknown =
    check === undefined
      ? x["run"]
      : Array.isArray(checks)
        ? checks[check]
        : undefined;
  return (isObject(entry) ? readWeight(entry["weight"]) : undefined) ?? 1;
}

/**
 * A turn's limits from a caller that knows of time the turn must not be charged for. The
 * executor hands these as a turn's `limits`; a driver passes them on as it got them.
 */
export interface PausableLimits extends TurnLimits {
  /**
   * Milliseconds since `since` that the turn must not be charged for: the time its task's
   * commands waited for the machine's work pool (1194). Absent: none.
   */
  paused?: (since: number) => number;
}

/** The environment of a command that holds units. */
export function unitsEnv(
  env: NodeJS.ProcessEnv,
  held: WorkHeld | undefined,
): NodeJS.ProcessEnv {
  return held === undefined ? env : { ...env, [UNITS_ENV]: String(held.units) };
}

/** What `runPooled` gives back: the command's own result, when it started, and the wait's event. */
interface Pooled<T> {
  result: T;
  /** `Date.now()` when the units were held: the command's clock starts here, not at the ask. */
  startedAt: number;
  /** `work.waited`, when the command had to wait; else nothing. */
  events: NewEvent[];
}

/** Whether a command of this weight waits in the pool at all: weight 0 never does. */
export const entersPool = (weight: Weight): boolean => weight !== 0;

/**
 * Runs one command of a stage under the pool. `run` is called once the units are held and is
 * told what is held; `cost` reads the command's result out of what it returned (undefined: it
 * never ran). Weight 0, and an executor with no pool, run at once and hold nothing.
 */
export async function runPooled<T>(
  input: {
    gate: WorkGate | undefined;
    ask: WorkAsk;
    visit: number;
    context: Partial<EventContext>;
    signal?: AbortSignal;
  },
  run: (held: WorkHeld | undefined) => Promise<T>,
  cost: (result: T) => CommandResult | undefined,
): Promise<Pooled<T>> {
  const { gate, ask } = input;
  if (gate === undefined || !entersPool(ask.weight))
    return { startedAt: Date.now(), result: await run(undefined), events: [] };
  const held = await gate.enter(ask, input.signal).catch((error: unknown) => {
    // Stopped while it waited: the executor reads the signal's own reason, as after a command.
    throw input.signal?.aborted === true ? input.signal.reason : error;
  });
  const startedAt = Date.now();
  let spent: WorkCost | undefined;
  try {
    const result = await run(held);
    const ran = cost(result);
    if (ran !== undefined) {
      spent = { wallMs: Date.now() - startedAt, exitCode: ran.exitCode };
      if (ran.cpuMs !== undefined) spent.cpuMs = ran.cpuMs;
    }
    const events =
      held.behind.length === 0
        ? []
        : [
            newEvent(
              "work.waited",
              {
                visit: input.visit,
                kind: ask.kind === "check" ? "check" : "command",
                name: ask.label,
                units: held.units,
                size: held.size,
                waitedMs: held.waitedMs,
                behind: held.behind,
              },
              input.context,
            ),
          ];
    return { result, startedAt, events };
  } finally {
    held.done(spent);
  }
}
