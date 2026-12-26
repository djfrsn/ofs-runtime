/**
 * Runs the queued benchmark runs of every factory in `ofs start` (docs/measure.md, "How a run goes
 * on"). `first`, `keptSlots` and `rest` are called at each look of the runner's loop: the trials of a run
 * that goes first ask in `first`, before the real tasks. In `keptSlots` the others ask for the slots their
 * factory keeps for benchmarks (docs/queue.md), after the tasks that go first. `rest` comes after all
 * tasks, and there they take only what no task waits for (`slots.ts`).
 *
 * Everything a run is lives in its log (`src/measure/bench-run.ts`). What is kept here is what this
 * process has under way, so a runner that starts again goes on from the log.
 */
import { existsSync } from "node:fs";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { queuedAfter, type BenchRunState } from "../measure/bench-run.js";
import { openBenchStore } from "../measure/paths.js";
import { describeError } from "../harness/errors.js";
import type { Store } from "../exec/store.js";
import { noteWaiting } from "./bench-end.js";
import { benchFolder } from "./bench-read.js";
import { LiveRun, type Look, type RunnerSide } from "./bench-live.js";
import type { Runtime } from "./runtime.js";
import {
  NO_SLOT_LEFT,
  numbersOf,
  type RunLimits,
  slotsAsked,
} from "./factory-slots.js";
import { SlotAsker } from "./slots.js";

/** The benchmark store of a factory, and how far its log was read for new runs. */
interface Known {
  store: Store;
  seq: number;
}

export class BenchRunner {
  private readonly runtime: Runtime;
  private readonly options: RunnerSide;
  private readonly asker: SlotAsker;
  private readonly stores = new Map<string, Known>();
  /** Why a factory's benchmark store could not be read, as last said. */
  private readonly unread = new Map<string, string>();
  /** Whether a runner that hands over still runs trials of the run: they are not lost. */
  private readonly elsewhere: (key: string) => boolean;
  private live: LiveRun[] = [];
  /** The runs of this look with their state, the oldest first. */
  private looks: Look[] = [];
  /** Trials that asked for a slot in this look and got none. */
  private waits = new Set<string>();

  constructor(
    runtime: Runtime,
    options: RunnerSide,
    elsewhere: (key: string) => boolean = () => false,
  ) {
    this.runtime = runtime;
    this.elsewhere = elsewhere;
    this.options = options;
    this.asker = new SlotAsker(runtime.machine);
    options.quit.addEventListener("abort", () => {
      for (const run of this.live) void run.closeAgents();
    });
  }

  /** Trials that run at this moment. */
  get running(): number {
    return this.live.reduce((sum, run) => sum + run.running, 0);
  }

  /** The runs with something under way here, by their `benchKey`. */
  get keys(): string[] {
    return this.live.filter((run) => run.busy).map((run) => run.key);
  }

  /** What keeps a runner that drains from ending: a run that waits for a limit does not. */
  get busy(): number {
    return this.waits.size + this.live.filter((run) => run.busy).length;
  }

  /** Reads the runs, and starts the trials that go ahead of the tasks that wait. */
  first(config: MachineConfig, limits: RunLimits): void {
    this.waits = new Set();
    for (const entry of config.factories) this.find(entry);
    const registered = new Set(config.factories.map(({ id }) => id));
    const looks = this.live
      .filter((run) => registered.has(run.entry.id))
      .filter((run) => !this.elsewhere(run.key))
      .map((run) => run.look())
      .filter((look) => look !== undefined);
    this.live = this.live.filter((run) => !run.over);
    this.looks = looks.toSorted((a, b) =>
      a.state.queuedAt.localeCompare(b.state.queuedAt),
    );
    this.start(true, limits);
  }

  /** Starts trials in the slots their factories keep for benchmarks, as far as those are free. */
  keptSlots(limits: RunLimits): void {
    const { asker, waits } = this;
    const left = new Map<string, number>();
    for (const { run, state } of this.looks) {
      if (this.options.stop.aborted) return;
      if (state.now) continue;
      const { id } = run.entry;
      const kept = left.get(id) ?? this.keptFree(run.entry, limits);
      if (kept <= 0) continue;
      const places = { asker, waits, limits, kept };
      run.start(state, places);
      left.set(id, places.kept);
    }
    // What started now is no longer open when the others are looked for.
    if (left.size === 0) return;
    this.looks = this.looks.flatMap(({ run }) => run.look() ?? []);
  }

  /** The slots the factory keeps for benchmarks that no trial uses. */
  private keptFree(entry: RegisteredFactory, limits: RunLimits): number {
    const { benchmarks } = numbersOf(entry, this.runtime.store(entry), limits);
    if (benchmarks === 0) return 0;
    const trials = this.runtime.machine
      .slots()
      .filter((one) => one.factoryId === entry.id && one.taskId.includes("/"));
    return benchmarks - trials.length;
  }

  /** Starts the other trials, in the places the tasks left. */
  rest(limits: RunLimits): void {
    this.start(false, limits);
    this.asker.keep(this.waits);
  }

  /**
   * One run after the other: the next one gets what the first has no trial for. Behind a run that
   * waits for places no other starts a trial, but for the runs of other factories when it is only
   * its own factory's share that is used up. One whose factory has no slot at all asks for none, so
   * that neither another run nor the end of a runner that drains waits for it; its log says why.
   */
  private start(now: boolean, limits: RunLimits): void {
    const { asker, waits } = this;
    const full = new Set<string>();
    let blocked = false;
    for (const { run, state } of this.looks) {
      if (this.options.stop.aborted) return;
      if (state.now !== now) continue;
      const { entry } = run;
      const store = this.runtime.store(entry);
      if (slotsAsked(entry, store, limits).limit === 0) {
        run.start(state, undefined);
        this.noteNoSlot(entry, state);
        continue;
      }
      const mayAsk = !blocked && !full.has(entry.id);
      if (run.start(state, mayAsk ? { asker, waits, limits } : undefined))
        continue;
      if (this.shareUsed(entry, state, limits)) full.add(entry.id);
      else blocked = true;
    }
  }

  private noteNoSlot({ id }: RegisteredFactory, state: BenchRunState): void {
    const known = this.stores.get(id);
    if (known !== undefined && noteWaiting(known.store, state, NO_SLOT_LEFT))
      this.options.log(`benchmark run ${state.runId} waits: ${NO_SLOT_LEFT}`);
  }

  /** Whether the factory's part of the slots has no room for one more group of the run. */
  private shareUsed(
    entry: RegisteredFactory,
    { plan }: BenchRunState,
    limits: RunLimits,
  ): boolean {
    const store = this.runtime.store(entry);
    const { limit, share, keep } = slotsAsked(entry, store, limits);
    // Without a share or a number of its own it waits for what every factory uses.
    const most = keep === undefined ? share : limit - keep;
    if (most === undefined) return false;
    const slots = this.runtime.machine.slots();
    const held = slots.filter(({ factoryId }) => factoryId === entry.id);
    return held.length + plan.configurations.length > most;
  }

  /** Takes up the runs queued since the last look, and at the first look every one that is not over. */
  private find(entry: RegisteredFactory): void {
    try {
      const known = this.stores.get(entry.id) ?? this.open(entry);
      if (known === undefined) return;
      for (const { runId, seq } of queuedAfter(known.store, known.seq)) {
        known.seq = seq;
        this.live.push(
          new LiveRun(
            this.runtime,
            { entry, store: known.store, runId },
            this.options,
          ),
        );
      }
      this.unread.delete(entry.id);
    } catch (error) {
      const why = describeError(error);
      if (this.unread.get(entry.id) !== why)
        this.options.log(`benchmarks of ${entry.name} not read: ${why}`);
      this.unread.set(entry.id, why);
    }
  }

  private open(entry: RegisteredFactory): Known | undefined {
    const { env } = this.runtime;
    if (!existsSync(benchFolder(entry, env).stateDb)) return undefined;
    const store = openBenchStore(
      { name: entry.name, root: entry.path },
      { env, now: this.runtime.store(entry).now },
    );
    const known = { store, seq: 0 };
    this.stores.set(entry.id, known);
    return known;
  }

  /** Waits until every trial and report that is under way has ended. */
  async settle(): Promise<void> {
    // It asks for no slot any more: a runner that starts steps again asks anew, with another one.
    this.waits = new Set();
    await Promise.all(this.live.map((run) => run.settle()));
  }

  /** Closes the agents and the stores. */
  async end(): Promise<void> {
    this.asker.end();
    await Promise.all(this.live.map((run) => run.closeAgents()));
    // A trial still under way at a quit has no store to write to: the next runner counts it as cut.
    for (const { store } of this.stores.values()) store.close();
  }
}
