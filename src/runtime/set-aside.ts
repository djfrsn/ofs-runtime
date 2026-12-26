/** What the runner's loop (`start.ts`) leaves alone for a while: factories, and tasks. */
import { factoryState, shortDigest } from "../exec/factory-digest.js";
import type { TaskRecord } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { notLoaded, type RunnerHolds, scope, taskKey } from "./runner-holds.js";
import type { Runtime } from "./runtime.js";
import type { WhyNot } from "./why-not.js";

/** The files a task runs on: its copy of the factory, by digest. */
export const filesOf = (
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
) => factoryState(runtime.store(entry), taskId).digest;

const scopeText = (files: string | undefined): string =>
  files === undefined ? "" : `, its tasks on files ${shortDigest(files)}`;

/**
 * What `ofs start` cannot use now: a whole factory (a store that does not open), or the tasks that
 * run on one copy of its files (this machine cannot run it). Each is left alone for `delayMs` and
 * then looked at again. The reason is logged once, and again only when it changes.
 */
export function brokenFactories(
  log: (line: string) => void,
  delayMs: number,
  holds: RunnerHolds,
) {
  return {
    skip(entry: RegisteredFactory, said: string, files?: string): void {
      const until = Date.now() + delayMs;
      if (holds.set(scope(entry.id, files), until, notLoaded(said)))
        log(
          `skipping factory ${entry.name} (${entry.id})${scopeText(files)}: ${said}`,
        );
    },
    /** The whole factory is set aside. */
    skipped: (entry: RegisteredFactory): boolean =>
      holds.on(scope(entry.id)) !== undefined,
  };
}

/** The tasks that are left alone for a while, or for good, and those that run here. */
export function setAside(runtime: Runtime, holds: RunnerHolds, holdMs: number) {
  const inFlight = new Map<string, Promise<void>>();
  return {
    inFlight,
    /** Holds a task back: until the next look after the delay, or for good under `--drain`. */
    block: (key: string, why?: string, until = Date.now() + holdMs): void => {
      holds.set(key, until, why);
    },
    held: (entry: RegisteredFactory, { id }: TaskRecord): WhyNot | undefined =>
      inFlight.has(taskKey(entry.id, id))
        ? { is: "running" }
        : holds.of(entry.id, id, filesOf(runtime, entry, id)),
  };
}
