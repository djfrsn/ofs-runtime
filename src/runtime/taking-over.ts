/**
 * What the runner that took over knows of the ones that still end their steps, and what it writes
 * into the logs (docs/execution.md, "A runner that takes over"). A task's step needs nothing of
 * this: its lease and the run slots hold across processes. What a runner does beside the tasks has
 * no lease, so the new one begins none of it before the old one said what of it still runs there.
 */
import { EVENT_SCHEMA_VERSION, newEvent } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import { SCHEMA_VERSION, type Store } from "../exec/store.js";
import type { LeavingRunner, RunnerBuild } from "./handover.js";
import type { Runtime } from "./runtime.js";
import { stepCount } from "./stop.js";
import { packageVersion } from "./version.js";

/** This build, as it is compared with a runner that is alive. */
export const thisBuild = (): RunnerBuild => ({
  version: packageVersion(),
  store: SCHEMA_VERSION,
  events: EVENT_SCHEMA_VERSION,
});

/** The runners that hand over to this one, as last looked at. */
export class OldRunners {
  private readonly runtime: Runtime;
  private leaving: readonly LeavingRunner[];

  constructor(runtime: Runtime) {
    this.runtime = runtime;
    this.leaving = runtime.machine.leaving();
  }

  /** Reads them again. Once none is left there is none again: only a later runner takes over from this one. */
  look(): void {
    if (this.any) this.leaving = this.runtime.machine.leaving();
  }

  get any(): boolean {
    return this.leaving.length > 0;
  }

  /** Whether one of them does this, or may still begin it. */
  does(key: string): boolean {
    return this.leaving.some(
      ({ busy }) => busy === undefined || busy.includes(key),
    );
  }
}

/** The unfinished tasks a handover concerns: those the old runner works on, and those that run. */
function tasksOf(
  store: Store,
  factoryId: string,
  { pid }: LeavingRunner,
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

/** Writes one handover into the logs of a factory's tasks, once for each. */
function noteIn(
  runtime: Runtime,
  store: Store,
  factoryId: string,
  old: LeavingRunner,
): void {
  const { steps, ...to } = old.handedTo;
  const from = { pid: old.pid, version: old.version };
  store.transaction(() => {
    for (const taskId of tasksOf(store, factoryId, old, runtime)) {
      const said = store
        .eventsOf(taskId, ["runner.handover"])
        .some(
          (e) =>
            e.type === "runner.handover" &&
            e.payload.from.pid === from.pid &&
            e.payload.to.pid === to.pid,
        );
      if (said) continue;
      store.append(taskId, [newEvent("runner.handover", { from, to, steps })], {
        runId: rootRunId(taskId),
      });
    }
  });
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
    for (const entry of runtime.config().factories) {
      try {
        noteIn(runtime, runtime.store(entry), entry.id, old);
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        log(`the handover is not in the logs of ${entry.name}: ${why}`);
      }
    }
    runtime.machine.handoverNoted(old.owner);
  }
}
