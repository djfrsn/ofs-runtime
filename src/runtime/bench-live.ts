/**
 * One queued benchmark run in the runner: which of its trials start next, each trial's record in
 * the log, and the report at its end. `bench-runner.ts` decides when it is asked.
 */
import { rm } from "node:fs/promises";
import type { LimitTurn } from "../exec/agent-limits.js";
import { TERMINAL_STATUSES, type Store } from "../exec/store.js";
import type { BenchCell } from "../exec/events/benchmark.js";
import { newEvent } from "../exec/events.js";
import { describeError } from "../harness/errors.js";
import {
  hasEnded,
  readBenchRun,
  type BenchAttempt,
  type BenchRunState,
  type BenchTrialState,
} from "../measure/bench-run.js";
import { BenchWork } from "../measure/bench-work.js";
import { benchRunDir, trialDir } from "../measure/paths.js";
import { trialTaskName } from "../measure/trial.js";
import { endTask } from "../measure/trial-drive.js";
import { keptRecord } from "../measure/trial-keep.js";
import type { AgentDriver } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import { eventsOfEnd, finishRun, judgedAgain } from "./bench-end.js";
import { placeFor, type Places } from "./bench-places.js";
import { planSource } from "./bench-source.js";
import { slotsAsked } from "./factory-slots.js";
import { benchKey } from "./handover.js";
import type { Runtime } from "./runtime.js";
import type { SlotRequest, WaitedSlot } from "./slots.js";

/** What the runner gives each of its benchmark runs. */
export interface RunnerSide {
  log: (line: string) => void;
  /** Wakes the runner's loop when something ended. */
  wake: () => void;
  /** The runner's stop: no trial starts, and the ones that run are cut before their next step. */
  stop: AbortSignal;
  /** The runner quits at once. */
  quit: AbortSignal;
  /** How long a run whose factory cannot be used is left alone. */
  holdMs: number;
}

/** A run and its state at one look of the runner. */
export interface Look {
  run: LiveRun;
  state: BenchRunState;
}

/** What the trials run with, once the plan's factory was read. */
interface Ready {
  work: BenchWork;
  judge: AgentDriver;
}

/** The runner that ran it is gone, or its end could not be written. */
const LOST = "the runner stopped while the trial ran";

const sameGroup = (a: BenchCell, b: BenchCell): boolean =>
  a.task === b.task && a.trial === b.trial;

export class LiveRun {
  readonly entry: RegisteredFactory;
  private readonly runtime: Runtime;
  private readonly store: Store;
  private readonly runId: string;
  private readonly options: RunnerSide;
  /** The trials this process runs, by their index. */
  private readonly trials = new Map<number, Promise<void>>();
  private ready: Ready | undefined;
  /** Reading the factory, or writing the report. */
  private pending: Promise<void> | undefined;
  /** After something of the run could not be done: not tried again before this time. */
  private heldUntil = 0;
  /** Nothing is left to do for it. */
  over = false;

  constructor(
    runtime: Runtime,
    {
      entry,
      store,
      runId,
    }: { entry: RegisteredFactory; store: Store; runId: string },
    options: RunnerSide,
  ) {
    this.runtime = runtime;
    this.entry = entry;
    this.store = store;
    this.runId = runId;
    this.options = options;
  }

  /** Its name among what a runner that hands over still does. */
  get key(): string {
    return benchKey(this.entry.id, this.runId);
  }

  get running(): number {
    return this.trials.size;
  }

  get busy(): boolean {
    return this.trials.size > 0 || this.pending !== undefined;
  }

  /** The run's state now; undefined once it is over. */
  look(): Look | undefined {
    const state = readBenchRun(this.store, this.runId);
    if (state !== undefined && !hasEnded(state)) return { run: this, state };
    this.over = this.pending === undefined;
    // Cancelled before its first trial, from another process: its drivers are still open.
    if (this.over) void this.closeAgents();
    return undefined;
  }

  /**
   * Starts the trials there are places for, or what else the run needs next. False when it waits
   * for places, also while its factory is still being read: else a later run that was read sooner
   * would take them all. Without `places` an earlier run waits for them: this one starts no trial,
   * and still takes up the trials a killed runner left and writes its report.
   */
  start(state: BenchRunState, places: Places | undefined): boolean {
    if (this.heldUntil > Date.now()) return true;
    const lost = state.attempts.filter(
      ({ ended, index }) => ended === undefined && !this.trials.has(index),
    );
    const open = state.trials.filter((trial) => trial.state === "waiting");
    const unjudged = state.attempts.filter(
      ({ judgeWaitsFor }) => judgeWaitsFor !== undefined,
    );
    const last =
      state.status === "cancelling" || open.length + unjudged.length === 0;
    if (this.pending !== undefined && this.ready !== undefined) return true;
    if (places === undefined && lost.length === 0 && !last) return true;
    if (this.ready === undefined) {
      if (this.pending === undefined) this.pend(this.prepareOrEnd(state));
      this.standInLine(state, open, places);
      return last;
    }
    if (lost.length > 0) {
      this.pend(this.recover(this.ready, lost));
      return true;
    }
    if (last) {
      if (this.trials.size === 0) this.pend(this.finish(this.ready, state));
      return true;
    }
    if (places === undefined) return true;
    const { ready } = this;
    return (
      this.judgeOpen(ready, { state, unjudged }, places) &&
      this.startOpen(ready, { state, open }, places)
    );
  }

  /**
   * Asks the judge again about the trials that ended while it was at its usage limit. One finds out
   * whether the limit is over, and the others follow it. Each takes a place, as a trial does.
   */
  private judgeOpen(
    { work }: Ready,
    { state, unjudged }: { state: BenchRunState; unjudged: BenchAttempt[] },
    places: Places,
  ): boolean {
    const { waits } = places;
    for (const attempt of unjudged) {
      const { index, judgeWaitsFor: agent = "" } = attempt;
      if (this.trials.has(index)) continue;
      const turn = this.limitOf(agent);
      if (turn === "wait") continue;
      const asked = unjudged.some((other) => this.trials.has(other.index));
      if (turn === "try" && asked) continue;
      const request = this.request(attempt, state.now, places);
      const slot = placeFor(request, places);
      if (slot === undefined) {
        waits.add(`${request.factoryId}/${request.taskId}`);
        return false;
      }
      this.trials.set(index, this.judge(work, attempt, slot));
    }
    return true;
  }

  private async judge(
    work: BenchWork,
    attempt: BenchAttempt,
    slot: WaitedSlot,
  ): Promise<void> {
    const { index, configuration, task, trial } = attempt;
    const name = `${this.runId} ${configuration} / ${task} #${trial}`;
    try {
      const runDir = benchRunDir(this.store.paths, this.runId);
      const judged = await judgedAgain(work, runDir, attempt);
      if (judged === undefined) return;
      this.append([newEvent("bench.run.trial.judged", judged)]);
      this.options.log(
        `benchmark trial ${name} judged: ${judged.notRun ?? "graded, hidden"}`,
      );
    } catch (error) {
      if (!this.options.quit.aborted)
        this.hold(`trial ${name} could not be judged: ${describeError(error)}`);
    } finally {
      slot.release();
      this.trials.delete(index);
      this.options.wake();
    }
  }

  /**
   * A run that goes first, or that slots are kept for, is in line while its factory is still being
   * read, so that no task and no later run takes its places meanwhile: for one place, or for as many
   * as are kept. The places themselves are asked for once there is a trial to start.
   */
  private standInLine(
    { now, status }: BenchRunState,
    open: readonly BenchTrialState[],
    places: Places | undefined,
  ): void {
    if (status === "cancelling" || places === undefined) return;
    const { kept } = places;
    if (!now && kept === undefined) return;
    const next = open.slice(0, kept ?? 1);
    for (const cell of next) {
      const request = this.request(cell, now, places);
      places.asker.tryAcquire({ ...request, limit: 0 });
      places.waits.add(`${request.factoryId}/${request.taskId}`);
    }
    if (kept !== undefined) places.kept = kept - next.length;
  }

  private startOpen(
    { work }: Ready,
    { state, open }: { state: BenchRunState; open: BenchTrialState[] },
    places: Places,
  ): boolean {
    const limited = this.atLimit(state);
    if (limited === "wait") return true;
    if (limited === "try") {
      // One trial finds out whether the limit is over, as one task does.
      if (this.trials.size > 0) return true;
      const asked = state.limit?.configuration;
      const cell = open.find((o) => o.configuration === asked) ?? open[0];
      return (
        cell === undefined ||
        this.startSome(work, { state, group: [cell] }, places)
      );
    }
    let left = open;
    while (left[0] !== undefined) {
      const [next] = left;
      const group = left.filter((cell) => sameGroup(cell, next));
      if (!this.startSome(work, { state, group }, places)) return false;
      left = left.filter((cell) => !sameGroup(cell, next));
    }
    return true;
  }

  /** Whether the agent that cut a trial is still at its limit, and whether it is time to try. */
  private atLimit({ limit }: BenchRunState): LimitTurn {
    return limit === undefined ? "free" : this.limitOf(limit.agent);
  }

  private limitOf(agent: string): LimitTurn {
    const { agentLimits } = this.store;
    if (!agentLimits.standing(agent)) return "free";
    return agentLimits.look(agent, this.runId) === "wait" ? "wait" : "try";
  }

  /**
   * Starts the configurations of one task and trial number side by side. Without a place for each,
   * a new group waits while others of the run go on, unless the run goes first; false then, and
   * when some got no place.
   */
  private startSome(
    work: BenchWork,
    { state, group }: { state: BenchRunState; group: BenchTrialState[] },
    places: Places,
  ): boolean {
    const { waits } = places;
    const slots: { cell: BenchCell; slot: WaitedSlot }[] = [];
    for (const cell of group) {
      const request = this.request(cell, state.now, places);
      const slot = placeFor(request, places);
      if (slot === undefined) {
        waits.add(`${request.factoryId}/${request.taskId}`);
        break;
      }
      slots.push({ cell, slot });
    }
    const whole = slots.length === group.length;
    const begun = state.trials.some(
      (trial) =>
        trial.state !== "waiting" &&
        group.some((cell) => sameGroup(trial, cell)),
    );
    if (whole || begun || state.now || this.trials.size === 0)
      for (const { cell, slot } of slots) this.launch(work, cell, slot);
    else for (const { slot } of slots) slot.release();
    return whole;
  }

  private request(
    { configuration, task, trial }: BenchCell,
    now: boolean,
    { limits, kept }: Places,
  ): SlotRequest {
    const { entry, runtime } = this;
    // One in a slot that is kept goes first for the slot alone.
    const inKept =
      kept === undefined ? { last: true } : { urgent: true, slotOnly: true };
    return {
      factoryId: entry.id,
      taskId: `${this.runId}/${configuration}/${task}/${trial}`,
      ...slotsAsked(entry, runtime.store(entry), limits),
      ...(now ? { urgent: true } : inKept),
    };
  }

  private launch(work: BenchWork, cell: BenchCell, slot: WaitedSlot): void {
    const index = this.begin(cell);
    if (index === undefined) {
      slot.release();
      return;
    }
    const { configuration, task, trial } = cell;
    const name = `${this.runId} ${configuration} / ${task} #${trial}`;
    this.options.log(`running benchmark trial ${name}`);
    const run = work
      .trial({ configuration, task, trial }, index)
      .then((record) => {
        this.append(eventsOfEnd(index, record));
        const reason = record.reason === undefined ? "" : `: ${record.reason}`;
        const how = record.cut === true ? "cut" : record.outcome;
        this.options.log(`benchmark trial ${name} ${how}${reason}`);
      })
      .catch((error: unknown) => {
        if (this.options.quit.aborted) return;
        // Its end is not in the log: the next look finds a trial nobody runs, and cuts it.
        this.hold(
          `trial ${name} could not be recorded: ${describeError(error)}`,
        );
      })
      .finally(() => {
        slot.release();
        this.trials.delete(index);
        this.options.wake();
      });
    this.trials.set(index, run);
  }

  /** Writes down that the trial starts; undefined when the run was cancelled meanwhile. */
  private begin({ configuration, task, trial }: BenchCell): number | undefined {
    return this.store.transaction(() => {
      const state = readBenchRun(this.store, this.runId);
      if (state === undefined || hasEnded(state)) return undefined;
      if (state.status === "cancelling") return undefined;
      const index = Math.max(0, ...state.attempts.map((a) => a.index)) + 1;
      this.append([
        newEvent("bench.run.trial.started", {
          configuration,
          task,
          trial,
          index,
        }),
      ]);
      return index;
    });
  }

  private append(events: ReturnType<typeof newEvent>[]): void {
    this.store.append(this.runId, events, { runId: this.runId });
  }

  /** Leaves the run alone for a while; its reason is in its log once, until something started. */
  private hold(reason: string): void {
    this.heldUntil = Date.now() + this.options.holdMs;
    this.options.log(`benchmark run ${this.runId} waits: ${reason}`);
    const state = readBenchRun(this.store, this.runId);
    if (state?.waiting?.reason !== reason)
      this.append([newEvent("bench.run.waiting", { reason })]);
  }

  private pend(work: Promise<void>): void {
    this.pending = work
      .catch((error: unknown) => {
        // At a quit the store may be closed: the next runner finds the run as its log has it.
        if (!this.options.quit.aborted) this.hold(describeError(error));
      })
      .finally(() => {
        this.pending = undefined;
        this.options.wake();
      });
  }

  /** A cancelled run whose factory cannot be read any more ends without a report; what it kept stays. */
  private async prepareOrEnd(state: BenchRunState): Promise<void> {
    try {
      await this.prepare(state);
    } catch (error) {
      if (state.status !== "cancelling") throw error;
      const reason = `no report was written: ${describeError(error)}`;
      this.append([
        newEvent("bench.run.ended", { state: "cancelled", reason }),
      ]);
    }
  }

  /** Reads the factory at the commit of the plan and makes the drivers. */
  private async prepare({ plan, queuedBy }: BenchRunState): Promise<void> {
    const { runtime, entry, store, runId } = this;
    // Loaded with the first run: a runner without one reads nothing of it.
    const { measureFactoryOf } = await import("./measure.js");
    const source = await planSource(runtime, entry, plan.factory);
    const measure = await measureFactoryOf(runtime, entry, source);
    const judge = measure.createDriver({ kind: "judge" });
    const work = new BenchWork({
      factory: measure.factory,
      suite: plan.suite.slug,
      store,
      runId,
      configurations: plan.configurations,
      tasks: plan.tasks,
      driverFor: ({ name }, hiddenFiles) =>
        measure.createDriver({
          kind: "trial",
          configuration: name,
          hiddenFiles,
        }),
      judgeDriver: judge,
      checkouts: measure.checkouts,
      now: store.now,
      actor: queuedBy,
      stop: this.options.stop,
      quit: this.options.quit,
      isolation: measure.trialIsolation,
      ...(measure.defaultHarnessType !== undefined && {
        defaultHarnessType: measure.defaultHarnessType,
      }),
      ...(measure.commands && { commands: measure.commands }),
    });
    this.ready = { work, judge };
  }

  /**
   * The trials a runner that is gone had under way: one that wrote its record had ended, and any
   * other is kept as cut. Their tasks are ended and their copies removed.
   */
  private async recover(
    { work }: Ready,
    lost: readonly BenchAttempt[],
  ): Promise<void> {
    const runDir = benchRunDir(this.store.paths, this.runId);
    for (const { index, startedAt: _at, ended: _ended, ...cell } of lost) {
      this.endLostTask(index);
      const dir = trialDir(this.store.paths, this.runId, index);
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
      const record = keptRecord(runDir, index) ?? work.cut(cell, index, LOST);
      this.append(eventsOfEnd(index, record));
      this.options.log(
        `benchmark trial ${this.runId} ${cell.configuration} / ${cell.task} #${cell.trial} ${record.cut === true ? `cut: ${LOST}` : "had ended"}`,
      );
    }
  }

  private endLostTask(index: number): void {
    const name = trialTaskName(this.runId, index);
    for (const task of this.store.listTasks()) {
      if (TERMINAL_STATUSES.includes(task.status)) continue;
      const [created] = this.store.eventsOf(task.id, ["task.created"]);
      if (created?.type === "task.created" && created.payload.name === name)
        endTask({ store: this.store }, task.id, `cut: ${LOST}`);
    }
  }

  /** Writes the report of what ran, and says how the run ended. */
  private async finish({ work }: Ready, state: BenchRunState): Promise<void> {
    const runDir = benchRunDir(this.store.paths, this.runId);
    const { ended, markdown } = finishRun(work, runDir, state);
    this.append([newEvent("bench.run.ended", ended)]);
    this.options.log(
      `benchmark run ${this.runId} ${ended.state}; report: ${markdown ?? "none"}`,
    );
    await this.closeAgents();
  }

  async closeAgents(): Promise<void> {
    const { ready } = this;
    this.ready = undefined;
    await Promise.all([ready?.work.close(), ready?.judge.close()]);
  }

  async settle(): Promise<void> {
    await Promise.all([this.pending, ...this.trials.values()]);
  }
}
