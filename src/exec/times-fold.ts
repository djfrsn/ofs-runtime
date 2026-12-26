/**
 * What each event of a task says of where its time went (`times.ts`), kept as intervals: the
 * turns, their tool calls, the checks, and every wait. They are laid over each other when the log
 * has been read (`stretches.ts`), so a time is of one kind whatever the events say: what is in
 * none of them is the runtime's own, and a wait wins over the work it is inside of.
 *
 * An event that ends something carries how long it took, and is written with its step. So it is
 * placed to end at that event, and never before the step began.
 */
import { isCheckRun } from "./check-runs.js";
import type { TimedTurn } from "./command-times.js";
import type { EventOf, OfsEvent } from "./events.js";
import {
  deal,
  noTimes,
  paint,
  type KindTimes,
  type Owner,
  type Span,
  type StretchKind,
} from "./stretches.js";
import {
  AFTER_THE_END,
  callsByTurn,
  isTaskWork,
  TAKEN_UP,
  THE_END,
} from "./times-events.js";
import {
  callIntervals,
  type NotedTimes,
  runningTurnTimes,
  type RunningTurn,
  type RunningTurnTimes,
} from "./times-running.js";
import type { Interval } from "./turn-times.js";

/** One attempt of a visit: its number, and its time in order. */
export interface OpenAttempt {
  attempt: number;
  spans: Span[];
}

/** The time before the first stage, or one stage visit. */
export interface OpenVisit {
  stage?: string;
  visit?: number;
  turns: number;
  turnsUnfinished: number;
  turnsRunning: number;
  checks: number;
  attempts: OpenAttempt[];
}

/** What the machine knows of a task that a runner has now (`src/runtime/task-work.ts`). */
export interface LiveWork {
  /** When the runner took the task; absent when the machine does not say. */
  since?: number;
  /** The waits of its commands for the work pool; one that goes on has no end. */
  waits: readonly { start: number; end?: number }[];
  /** Its check in the pool: since when it runs, or without a time that it still waits. */
  check?: { since?: number };
}

/** What lies over what, the lowest first. `off`: no runner has the task. */
const LAYERS = [
  ["off", "machine-wait"],
  ["thinking", "thinking"],
  ["agent", "agent"],
  ["commands", "commands"],
  ["checks", "checks"],
  ["forge", "forge-wait"],
  ["pool", "machine-wait"],
  ["gate", "approval"],
] as const satisfies readonly (readonly [string, StretchKind])[];

type Layer = (typeof LAYERS)[number][0];

const emptyVisit = (stage?: string, visit?: number): OpenVisit => ({
  ...(stage !== undefined && { stage }),
  ...(visit !== undefined && { visit }),
  turns: 0,
  turnsUnfinished: 0,
  turnsRunning: 0,
  checks: 0,
  attempts: [{ attempt: 1, spans: [] }],
});

/** Reads the events of a task in log order, then says where its time went. */
export class TimesFold {
  /** The time before the first stage, then each visit in the order the task made them. */
  readonly visits: [OpenVisit, ...OpenVisit[]] = [emptyVisit()];
  turnsWithoutTimes = 0;
  /** The times of the first event and of the last one that is counted. */
  first: number | undefined;
  lastEvent = 0;
  /** What the task is counted to: its last event, or `upTo`. */
  last = 0;
  /** The task's time goes on at `last`: its last stretch has no end. */
  open = false;

  private current = this.visits[0];
  private readonly owners: Owner[] = [];
  private readonly over = new Map<Layer, Interval[]>(
    LAYERS.map(([layer]) => [layer, []]),
  );
  private readonly calls: Map<string, TimedTurn["toolCalls"]>;
  private readonly noted: NotedTimes;

  /** Ids of the gates that are open. */
  private readonly gates = new Set<string>();
  /** The task is at an end: a gate it left open waits for no answer, until it is taken up. */
  private ended = false;
  private running = false;
  /** A command stage waits to be run again. */
  private asksAgain = false;
  /** When the last step was committed: what a later event reports began after it. */
  private stepAt = 0;
  /** The turn in flight: the latest `turn.started` that nothing has ended yet (decision 143). */
  private turn: { sessionKey: string; eventId: string; at: number } | undefined;
  /** The command of a command stage that has begun and not ended. */
  private commandAt: number | undefined;
  /** The task is at a check, and since when the runner that has it is. */
  private atCheck = false;
  private checkAt: number | undefined;
  /** How long the check or command whose event comes next had waited for the pool. */
  private waitedMs = 0;

  constructor(
    events: readonly OfsEvent[],
    turns: readonly TimedTurn[],
    noted: NotedTimes = {},
  ) {
    this.noted = noted;
    this.calls = callsByTurn(events, turns);
    for (const event of events) if (isTaskWork(event)) this.add(event);
  }

  /** The waits for the machine's work pool: what a command that waited did not take. */
  get poolWaits(): readonly Interval[] {
    return this.over.get("pool") ?? [];
  }

  private mark(layer: Layer, start: number, end: number): void {
    if (end > start) this.over.get(layer)?.push({ start, end });
  }

  private add(event: OfsEvent): void {
    const time = Date.parse(event.time);
    if (Number.isNaN(time)) return;
    if (this.ended && !AFTER_THE_END.test(event.type)) return;
    if (this.first === undefined) {
      this.first = this.last = this.stepAt = time;
      this.own(this.current);
    }
    // A clock that was set back takes no time away again.
    const at = Math.max(this.last, time);
    this.elapse(at, TAKEN_UP.test(event.type));
    this.last = this.lastEvent = at;
    this.readTimes(event, at);
    this.readState(event, at);
  }

  /** What the time up to `at` was by what the log said before it, but for what ran meanwhile. */
  private elapse(at: number, takenUp = false): void {
    // One that has ended waits for whoever takes it up again.
    if (this.ended ? takenUp : this.gates.size > 0)
      this.mark("gate", this.last, at);
    else if (this.asksAgain) this.mark("forge", this.last, at);
    else if (!this.running) this.mark("off", this.last, at);
  }

  /** The time from now on is of this visit, and of its last attempt. */
  private own(visit: OpenVisit): void {
    this.current = visit;
    const attempt = visit.attempts.at(-1);
    if (attempt !== undefined)
      this.owners.push({ from: this.last, spans: attempt.spans });
  }

  // --- what an event says of the time before it ----------------------------------------------

  private readTimes(event: OfsEvent, at: number): void {
    switch (event.type) {
      case "turn.started":
        // A judge turn always carries its duration; one that never returned is the runtime's time.
        if (event.payload.kind !== "judge") this.cutTurn(at);
        break;
      case "error":
      case "turn.limited":
      case "work.stopped":
      case "runner.stopped":
        this.cut(at);
        break;
      case "runner.started":
        // It is written with the runner's first step, but at once when it takes over from a dead one.
        if (event.payload.takeover !== undefined) this.cut(at);
        break;
      case "turn.completed":
        this.readTurn(event, at);
        break;
      case "check.ran":
        if (isCheckRun(event))
          this.readCheck(event.payload.durationMs, this.checkEnd(event, at));
        break;
      case "command.started":
        this.cutCommand(at);
        break;
      case "command.ended":
        this.readCommand(event, at);
        break;
      case "work.waited":
        this.readWait(event);
        break;
      default:
        break;
    }
  }

  private checkEnd({ id }: OfsEvent, at: number): number {
    return Math.min(at, this.noted.checkEnds?.get(id) ?? at);
  }

  /**
   * One agent turn. Its duration is the one it carries; a log from before that takes the time
   * between the turn's two events, which is close (the step of a turn holds little else).
   */
  private readTurn(event: EventOf<"turn.completed">, at: number): void {
    const { durationMs, toolMs, toolCalls, sessionKey, kind } = event.payload;
    const started =
      this.turn?.sessionKey === sessionKey ? this.turn.at : undefined;
    // A gate's judge turns return while the turn that decided the gate waits for its step to end.
    if (kind !== "judge") this.turn = undefined;
    this.current.turns += 1;
    if (durationMs === undefined) this.turnsWithoutTimes += 1;
    const start = started ?? this.sinceStep(at - (durationMs ?? 0));
    const end = Math.min(at, start + (durationMs ?? at));
    const calls = callIntervals(this.calls.get(event.id) ?? []);
    // Where its calls carry no time, or are not stored with it, nothing says when they ran.
    if (toolMs === undefined || (toolCalls > 0 && calls === undefined))
      this.mark("agent", start, end);
    else this.markTurn({ start, end }, calls ?? []);
  }

  private markTurn({ start, end }: Interval, calls: readonly Interval[]): void {
    this.mark("thinking", start, end);
    for (const call of calls)
      this.mark(
        "commands",
        Math.max(start, call.start),
        Math.min(end, call.end),
      );
  }

  /** `time`, or when the last step was committed if that was later. */
  private sinceStep(time: number): number {
    return Math.max(this.stepAt, time);
  }

  private readCheck(durationMs: number, at: number): void {
    this.current.checks += 1;
    const start = this.sinceStep(at - durationMs);
    this.mark("checks", start, at);
    this.waitedBefore(start);
    this.checkAt = undefined;
  }

  /** A run that ends with "ask again" only looked: it is part of the wait. */
  private readCommand(event: EventOf<"command.ended">, at: number): void {
    const { durationMs, result } = event.payload;
    const start = this.commandAt ?? this.sinceStep(at - durationMs);
    const end = Math.min(at, start + durationMs);
    this.mark(result === "retry" ? "forge" : "checks", start, end);
    this.waitedBefore(start);
    this.commandAt = undefined;
  }

  /** The wait of a check or a command is logged when it ends, and came before it began. */
  private waitedBefore(start: number): void {
    this.mark("pool", this.sinceStep(start - this.waitedMs), start);
    this.waitedMs = 0;
  }

  private readWait({ payload }: EventOf<"work.waited">): void {
    const start = Date.parse(payload.startedAt ?? "");
    if (Number.isNaN(start)) this.waitedMs = payload.waitedMs;
    else this.mark("pool", start, start + payload.waitedMs);
  }

  /**
   * A turn that was started and did not return is over at the first event that says so: the error
   * or the stop that ended it, the end of its runner, or, for a turn that died with its process,
   * the runner that took over or the next turn's start (which then includes the time until the
   * task was run again: the log does not say when a process died). Its time is the agent's, and
   * nothing splits it.
   */
  private cutTurn(at: number): void {
    if (this.turn === undefined) return;
    this.mark("agent", this.turn.at, at);
    this.current.turnsUnfinished += 1;
    this.turn = undefined;
  }

  private cutCommand(at: number): void {
    this.mark("checks", this.commandAt ?? at, at);
    this.commandAt = undefined;
  }

  /** What was at work is over, without a word of its own. */
  private cut(at: number): void {
    this.cutTurn(at);
    this.cutCommand(at);
    this.mark("checks", this.checkAt ?? at, at);
    this.checkAt = undefined;
    this.waitedMs = 0;
  }

  // --- what an event says of the time after it -----------------------------------------------

  private readState(event: OfsEvent, at: number): void {
    switch (event.type) {
      case "stage.started": {
        const visit = emptyVisit(event.stage ?? "?", event.payload.visit);
        this.visits.push(visit);
        this.own(visit);
        break;
      }
      case "stage.ended":
        this.backTo(event);
        break;
      // A runner's `runner.started` is appended with its first step, which can be after the
      // `turn.started` or `command.started` of that step: each of them says a runner is at work.
      case "turn.started":
        this.running = true;
        this.asksAgain = false;
        this.beginTurn(event, at);
        break;
      case "command.started":
        this.running = true;
        this.asksAgain = false;
        this.commandAt = at;
        break;
      case "command.retry_scheduled":
        this.asksAgain = true;
        break;
      case "runner.started":
      case "finally.started":
        this.running = true;
        break;
      case "runner.stopped":
        this.running = false;
        break;
      case "step.committed":
        this.stepAt = at;
        this.atCheck = event.payload.position.phase.kind === "checks";
        this.checkAt = this.atCheck ? at : undefined;
        break;
      default:
        this.readWaiting(event);
        break;
    }
  }

  /** The visit a `stage.ended` closes is the current one again (a scope stage after its child). */
  private backTo(event: EventOf<"stage.ended">): void {
    const visit = this.visits.findLast(
      (one) => one.stage === event.stage && one.visit === event.payload.visit,
    );
    if (visit !== undefined && visit !== this.current) this.own(visit);
  }

  private beginTurn(event: EventOf<"turn.started">, at: number): void {
    const { kind, sessionKey, attempt, visit } = event.payload;
    if (kind === "judge") return;
    this.turn = { sessionKey, eventId: event.id, at };
    const { current } = this;
    // A turn of an edge or a gate counts its own attempts.
    if (kind !== "stage" || event.stage !== current.stage) return;
    if (visit !== current.visit || current.attempts.at(-1)?.attempt === attempt)
      return;
    current.attempts.push({ attempt, spans: [] });
    this.own(current);
  }

  /**
   * Whether the task waits for an answer after the event. One that ended at an open gate
   * (cancelled there) waits for none, until it is taken up again.
   */
  private readWaiting(event: OfsEvent): void {
    const { type, payload } = event;
    if (type === "gate.opened" || type === "gate.reopened")
      this.gates.add(payload.gateId);
    else if (type === "gate.answered") this.gates.delete(payload.gateId);
    else if (TAKEN_UP.test(type) || THE_END.test(type)) {
      this.ended = THE_END.test(type);
      this.asksAgain = false;
    }
  }

  // --- the time up to now ----------------------------------------------------------------------

  /** Whether the task's time goes on: it has not ended, or its runner still works on its end. */
  goesOn(live: boolean): boolean {
    if (this.first === undefined) return false;
    return !this.ended || (live && this.running);
  }

  /**
   * Counts the task to `now`, for one whose time goes on. `live`: what the machine says while a
   * runner has the task, `running` the record of its turn. Returns the times of that turn.
   */
  upTo(
    now: number,
    live: LiveWork | undefined,
    running: RunningTurn | undefined,
  ): RunningTurnTimes | undefined {
    const { last } = this;
    // A millisecond more, which `settle` takes back: what begins right now is a stretch too.
    const end = Math.max(last, now) + 1;
    this.open = true;
    if (live === undefined) {
      // No runner has it, whatever the log says last: one that died wrote nothing.
      this.cutDead();
      this.elapse(end);
      this.last = end;
      return undefined;
    }
    const since = Math.min(end, Math.max(last, live.since ?? last));
    if (this.running || this.gates.size > 0 || this.asksAgain) this.elapse(end);
    else this.elapse(since);
    this.last = end;
    this.mark("checks", this.commandAt ?? end, end);
    if (this.atCheck) {
      const began = this.checkAt ?? since;
      const { check } = live;
      this.mark(
        "checks",
        check === undefined ? began : (check.since ?? end),
        end,
      );
    }
    for (const wait of live.waits)
      this.mark("pool", wait.start, wait.end ?? end);
    return this.runTurn(running, end);
  }

  /** The turn of a runner that is gone: what the log says of it is up to its last event. */
  private cutDead(): void {
    const { diedAt } = this.noted;
    this.mark("agent", this.turn?.at ?? this.last, diedAt ?? this.last);
    if (diedAt !== undefined)
      this.mark("checks", this.commandAt ?? this.checkAt ?? diedAt, diedAt);
    this.running = false;
  }

  private runTurn(
    running: RunningTurn | undefined,
    now: number,
  ): RunningTurnTimes | undefined {
    const open = this.turn;
    if (open === undefined) return undefined;
    // The record names the `turn.started` it belongs to: a record of an earlier turn of the same
    // conversation, left behind by a delete that failed, is not this turn.
    if (running?.startedEvent !== open.eventId) {
      this.mark("agent", open.at, now);
      return undefined;
    }
    this.current.turnsRunning += 1;
    const calls = callIntervals(running.toolCalls, now);
    if (running.toolCalls.length > 0 && calls === undefined)
      this.mark("agent", open.at, now);
    else this.markTurn({ start: open.at, end: now }, calls ?? []);
    return runningTurnTimes(running, open.at, now - 1);
  }

  /** Gives every attempt its time, in order, from the first event to the last or to `upTo`. */
  settle(): void {
    if (this.first === undefined) return;
    let spans: readonly Span[] = [
      { kind: "setup", start: this.first, end: this.last },
    ];
    for (const [layer, kind] of LAYERS)
      spans = paint(spans, this.over.get(layer) ?? [], kind);
    deal(spans, this.owners);
    const last = this.owners.at(-1)?.spans.at(-1);
    if (!this.open || last === undefined) return;
    last.end -= 1;
    this.last -= 1;
  }
}

/** The time of each kind in `spans`. */
export function timesOf(spans: readonly Span[]): KindTimes {
  const times = noTimes();
  for (const { kind, start, end } of spans) times[kind] += end - start;
  return times;
}
