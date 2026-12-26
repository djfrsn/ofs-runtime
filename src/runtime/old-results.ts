/**
 * Removes what came back in turns once it is older than the factory's number of days
 * (`x-ofs.keepResultsDays`, docs/events.md): beside the tasks of `ofs start`, once an hour, and when
 * a task run by `ofs run` or `ofs resume` ends. The number is read from the factory's present files,
 * and only when a file is old enough that it could matter; a factory whose files cannot be read
 * keeps its results until they can.
 */
import { positiveInt, xofs } from "../exec/config.js";
import { oldResults, sweepResults } from "../exec/results.js";
import type { Store } from "../exec/store.js";
import { benchFolderOf } from "../measure/paths.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Runtime } from "./runtime.js";

const EVERY_MS = 3_600_000;
/** The least a factory may set, in days. */
const LEAST_DAYS = 1;
const DEFAULT_DAYS = 14;

/** The factory's own store and that of its benchmark trials. */
const foldersOf = (store: Store): string[] => [
  store.paths.dir,
  benchFolderOf(store.paths),
];

/** Removes the results of the factory that are too old. */
async function removeOldResults(
  runtime: Runtime,
  entry: RegisteredFactory,
  store: Store,
): Promise<void> {
  const now = Date.now();
  const folders = foldersOf(store);
  if (!folders.some((dir) => oldResults(dir, LEAST_DAYS, now).length > 0))
    return;
  const use = await runtime.use(entry);
  let days: number;
  try {
    days = positiveInt(
      xofs(use.build.effective.ext, "factory")["keepResultsDays"],
      "factory: x-ofs.keepResultsDays",
      DEFAULT_DAYS,
    );
  } finally {
    await use.done();
  }
  for (const dir of folders) sweepResults(dir, days, now);
}

/** The same after a task that was run by itself: a failure is not that task's. */
export const tidyResults = (
  runtime: Runtime,
  entry: RegisteredFactory,
  store: Store,
): Promise<void> =>
  removeOldResults(runtime, entry, store).then(
    () => undefined,
    // Its files cannot be read now, which the runner says where it matters.
    () => undefined,
  );

export class OldResults {
  private readonly runtime: Runtime;
  private readonly wake: () => void;
  private readonly lookedAt = new Map<string, number>();
  private readonly running = new Set<Promise<void>>();

  constructor(runtime: Runtime, wake: () => void) {
    this.runtime = runtime;
    this.wake = wake;
  }

  get busy(): number {
    return this.running.size;
  }

  async settle(): Promise<void> {
    await Promise.all(this.running);
  }

  look(entry: RegisteredFactory, store: Store): void {
    const now = Date.now();
    if (now - (this.lookedAt.get(entry.id) ?? -Infinity) < EVERY_MS) return;
    this.lookedAt.set(entry.id, now);
    const run = tidyResults(this.runtime, entry, store).finally(() => {
      this.running.delete(run);
      this.wake();
    });
    this.running.add(run);
  }
}
