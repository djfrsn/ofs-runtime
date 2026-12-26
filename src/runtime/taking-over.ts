/**
 * What the runner that took over knows of the ones that still end their steps, and what it writes
 * into the logs (docs/execution.md, "A runner that takes over"). A task's step needs nothing of
 * this: its lease and the run slots hold across processes. What a runner does beside the tasks has
 * no lease, so the new one begins none of it before the old one said what of it still runs there.
 */
import {
  EVENT_SCHEMA_VERSION,
  newEvent,
  type OfsEvent,
} from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import { SCHEMA_VERSION, type Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { LeavingRunner, Outlived, RunnerBuild } from "./handover.js";
import type { Runtime } from "./runtime.js";
import { BESIDE_FORMAT } from "./runtime-tables.js";
import { stepCount } from "./stop.js";
import { packageVersion } from "./version.js";

/** This build, as it is compared with a runner that is alive. */
export const thisBuild = (): RunnerBuild => ({
  version: packageVersion(),
  store: SCHEMA_VERSION,
  events: EVENT_SCHEMA_VERSION,
  beside: BESIDE_FORMAT,
});

/**
 * The runners that hand over to this one, as last looked at. One that is silent is not waited for: it
 * begins nothing any more, and may hang for good.
 */
export class OldRunners {
  private readonly runtime: Runtime;
  /** What this process itself still does from before it handed over and took the lock back. */
  private readonly here: () => readonly string[];
  private leaving: readonly LeavingRunner[];

  constructor(runtime: Runtime, here: () => readonly string[] = () => []) {
    this.runtime = runtime;
    this.here = here;
    this.leaving = this.read();
  }

  private read(): LeavingRunner[] {
    return this.runtime.machine.leaving().filter(({ silent }) => !silent);
  }

  /** Reads them again. Once none is left there is none again: only a later runner takes over from this one. */
  look(): void {
    if (this.any) this.leaving = this.read();
  }

  get any(): boolean {
    return this.leaving.length > 0;
  }

  /** Whether one of them does this, or may still begin it. */
  does(key: string): boolean {
    return (
      this.here().includes(key) ||
      this.leaving.some(({ busy }) => busy === undefined || busy.includes(key))
    );
  }
}

/** The unfinished tasks a handover concerns: those the runner `pid` works on, and those that run. */
function tasksOf(
  store: Store,
  factoryId: string,
  pid: number,
  runtime: Runtime,
): Set<string> {
  const held = runtime.machine
    .slots()
    .filter((slot) => slot.pid === pid && slot.factoryId === factoryId)
    .map(({ taskId }) => taskId)
    // A benchmark's trial holds a slot too, and has no log here.
    .filter((id) => store.getTask(id) !== undefined);
  const running = store.listTasks({ status: "running" }).map(({ id }) => id);
  return new Set([...held, ...running]);
}

type Handover = Extract<OfsEvent, { type: "runner.handover" }>["payload"];

/** Writes one handover into the logs of a factory's tasks, once for each. `pid`: the old runner. */
function noteIn(
  runtime: Runtime,
  entry: RegisteredFactory,
  pid: number,
  handover: Handover,
): void {
  const { from, to } = handover;
  const { id: factoryId } = entry;
  const store = runtime.store(entry);
  store.transaction(() => {
    for (const taskId of tasksOf(store, factoryId, pid, runtime)) {
      const said = store
        .eventsOf(taskId, ["runner.handover"])
        .some(
          (e) =>
            e.type === "runner.handover" &&
            e.payload.from.pid === from.pid &&
            e.payload.to.pid === to.pid,
        );
      if (said) continue;
      store.append(taskId, [newEvent("runner.handover", handover)], {
        runId: rootRunId(taskId),
      });
    }
  });
}

/** Writes one handover into the logs of every factory. */
function noteInAll(
  runtime: Runtime,
  pid: number,
  handover: Handover,
  log: (line: string) => void,
): void {
  for (const entry of runtime.config().factories) {
    try {
      noteIn(runtime, entry, pid, handover);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      log(`the handover is not in the logs of ${entry.name}: ${why}`);
    }
  }
}

/**
 * Has the logs say of each handover that they do not say yet: this runner's own, and one of a
 * runner that died before it wrote it.
 */
export function noteHandovers(
  runtime: Runtime,
  log: (line: string) => void,
): void {
  for (const old of runtime.machine.leaving()) {
    if (old.handedTo.pid === process.pid)
      log(
        `took over from the runner (pid ${old.pid}, version ${old.version}): it ends ${stepCount(old.steps)} and starts no other`,
      );
    if (old.noted) continue;
    const { pid, version, steps } = old.handedTo;
    const from = { pid: old.pid, version: old.version };
    noteInAll(runtime, old.pid, { from, to: { pid, version }, steps }, log);
    runtime.machine.handoverNoted(old.owner);
  }
}

/** Says that the runner which took over from this one died, and that this one starts steps again. */
export function noteTakenBack(
  runtime: Runtime,
  { pid, version, steps }: Outlived,
  own: string,
  log: (line: string) => void,
): void {
  log(
    `the runner that took over (pid ${pid}, version ${version}) is gone: this one starts steps again`,
  );
  const to = { pid: process.pid, version: own };
  const from = { pid, version };
  noteInAll(runtime, process.pid, { from, to, steps, died: true }, log);
}
