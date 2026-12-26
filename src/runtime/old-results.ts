/**
 * Removes what came back in turns once it is older than the factory's number of days
 * (`x-ofs.keepResultsDays`, docs/events.md): beside the tasks of `ofs start`, once an hour, and when
 * a task run by `ofs run` or `ofs resume` ends. The number is read from the factory's present files,
 * and only when a file is old enough that it could matter; a factory whose files cannot be read
 * keeps its results until they can. The number of days its recorded operations are kept
 * (`x-ofs.telemetry.keepDays`, docs/telemetry.md) is told to their store at the same times.
 */
import { positiveInt, xofs } from "../exec/config.js";
import { isObject } from "../load/json.js";
import type { EffectiveFactory } from "../model/types.js";
import { oldResults, sweepResults } from "../exec/results.js";
import type { Store } from "../exec/store.js";
import { benchFolderOf } from "../measure/paths.js";
import type { RegisteredFactory } from "../registry/config.js";
import { asksForDays } from "../telemetry/read.js";
import { DAY_MS, KEEP_DAYS, keepDays } from "../telemetry/store.js";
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

/** How many days the factory keeps what came back in turns, and its recorded operations. */
interface Days {
  results: number;
  spans: number;
}

function daysOf({ ext }: EffectiveFactory): Days {
  const own = xofs(ext, "factory");
  const { telemetry } = own;
  const spans = isObject(telemetry) ? telemetry["keepDays"] : undefined;
  return {
    results: positiveInt(
      own["keepResultsDays"],
      "factory: x-ofs.keepResultsDays",
      DEFAULT_DAYS,
    ),
    spans: positiveInt(spans, "factory: x-ofs.telemetry.keepDays", KEEP_DAYS),
  };
}

/**
 * Removes the results of the factory that are too old. `ran` is the factory a task has just run
 * under: enough to tell the store of its records a first number of days, without reading the files
 * again (git is started for that).
 */
async function removeOldResults(
  runtime: Runtime,
  entry: RegisteredFactory,
  store: Store,
  ran?: EffectiveFactory,
): Promise<void> {
  const now = Date.now();
  const folders = foldersOf(store);
  const results = folders.some(
    (dir) => oldResults(dir, LEAST_DAYS, now).length > 0,
  );
  const spans = asksForDays(runtime.home, entry.id, now - LEAST_DAYS * DAY_MS);
  if (!results && spans === undefined) return;
  if (!results && spans === "never-told" && ran !== undefined) {
    keepDays(runtime.home, entry.id, daysOf(ran).spans);
    return;
  }
  const use = await runtime.use(entry);
  let days: Days;
  try {
    days = daysOf(use.build.effective);
  } finally {
    await use.done();
  }
  if (results) for (const dir of folders) sweepResults(dir, days.results, now);
  if (spans !== undefined) keepDays(runtime.home, entry.id, days.spans);
}

/** The same after a task that was run by itself: a failure is not that task's. */
export const tidyResults = (
  runtime: Runtime,
  entry: RegisteredFactory,
  store: Store,
  ran?: EffectiveFactory,
): Promise<void> =>
  removeOldResults(runtime, entry, store, ran).then(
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
