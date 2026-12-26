/**
 * What the runner does beside the tasks (`start.ts`): polls and schedules, benchmark runs, the search
 * for landed work, the upkeep and what follows the logs. While another runner hands over to this one,
 * it begins only what that one neither does nor may still begin (`taking-over.ts`).
 */
import type { Store } from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import type { RunnerSide } from "./bench-live.js";
import { BenchRunner } from "./bench-runner.js";
import { FoundWork } from "./found-work.js";
import { BESIDE } from "./handover.js";
import type { LogFollower } from "./log-follower.js";
import { OldResults } from "./old-results.js";
import type { Runtime } from "./runtime.js";
import { ComplaintSorter } from "./sort-complaints.js";
import type { OldRunners } from "./taking-over.js";
import { PollScheduler } from "./triggers.js";

interface BesideOptions {
  /** The runner's loop. `look` reads whether it was asked to stop. */
  on: RunnerSide & { look: () => void };
  /** The runners that hand over to this one. */
  old: OldRunners;
  deliveries: LogFollower;
}

export class BesideTasks {
  readonly bench: BenchRunner;
  private readonly options: BesideOptions;
  private readonly polls: PollScheduler;
  private readonly work: FoundWork;
  private readonly upkeep: readonly (ComplaintSorter | OldResults)[];

  constructor(runtime: Runtime, options: BesideOptions) {
    this.options = options;
    const { on, old } = options;
    this.polls = new PollScheduler(runtime, on.log, on.wake, (key) =>
      this.mayStart(key),
    );
    this.work = new FoundWork(runtime, on.log, on.wake, on.stop);
    this.bench = new BenchRunner(runtime, on, (key) => old.does(key));
    // What is done for a factory from its own store.
    this.upkeep = [
      new ComplaintSorter(runtime, on),
      new OldResults(runtime, on.wake),
    ];
  }

  /** Asked right before something begins: neither this runner stops, nor another one does it. */
  private mayStart(key: string): boolean {
    const { on, old } = this.options;
    on.look();
    return !on.stop.aborted && !old.does(key);
  }

  /**
   * Looks at a factory: poll triggers that are due start polls in the background, and schedules that
   * are due queue their task here.
   */
  async look(
    entry: RegisteredFactory,
    store: Store,
    config: MachineConfig,
  ): Promise<void> {
    await this.polls.look(entry, store).catch((error: unknown) => {
      const why = error instanceof Error ? error.message : String(error);
      this.options.on.log(`triggers of ${entry.name}: ${why}`);
    });
    if (!this.mayStart(BESIDE)) return;
    this.work.look(entry, store, config);
    this.options.deliveries.look(entry, store.maxSeq());
    for (const one of this.upkeep) one.look(entry, store);
  }

  /** Fetches the factory's default branch for queued tasks that wait until others land there. */
  fetch(
    { entry, store }: { entry: RegisteredFactory; store: Store },
    config: MachineConfig,
    atOnce: boolean,
  ): void {
    if (this.mayStart(BESIDE))
      this.work.fetchDefault(entry.path, { entry, store, config }, atOnce);
  }

  /** What of it runs for no poll and no benchmark. */
  private get rest(): boolean {
    const { deliveries } = this.options;
    return [this.work, deliveries, ...this.upkeep].some(({ busy }) => busy > 0);
  }

  get busy(): boolean {
    return this.polls.busy + this.bench.busy > 0 || this.rest;
  }

  /** What runs, each by the key another runner knows it by. */
  get keys(): string[] {
    const keys = [...this.polls.keys, ...this.bench.keys];
    return this.rest ? [...keys, BESIDE] : keys;
  }

  /** Waits for what runs; what follows the logs is not waited for. */
  async settle(): Promise<void> {
    const all = [this.polls, this.work, this.bench, ...this.upkeep];
    await Promise.all(all.map((one) => one.settle()));
  }

  async end(): Promise<void> {
    await Promise.all([this.options.deliveries.end(), this.bench.end()]);
  }
}
