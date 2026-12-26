/**
 * The spans of a task that its event log already tells: turns, checks, commands, setup steps, steps
 * of its end and gates. They are read from the log each time and stored nowhere else, so a task from
 * before anything was recorded has them too. A name in them (a check, a gate, a setup step) is the
 * factory's own, as the log has it.
 */
import { isCheckRun } from "../exec/check-runs.js";
import type { EventOf, OfsEvent } from "../exec/events.js";
import type { Facts, SpanEnd } from "./names.js";

/** What a span of the log is of. */
export type LogOperation =
  | "stage"
  /** The time before the first stage. */
  | "before-stages"
  | "turn"
  | "check"
  | "command"
  | "setup"
  | "finally"
  | "gate"
  /** Waiting for a runner, a run slot or the work pool. */
  | "wait.machine"
  /** Waiting until a command stage asks again. */
  | "wait.retry";

export interface LogSpan {
  id: string;
  name: LogOperation;
  startedAt: number;
  /** Absent while it runs. */
  durationMs?: number;
  end?: SpanEnd;
  facts?: Facts;
}

const timeOf = (event: OfsEvent): number => Date.parse(event.time);

function endAt(span: LogSpan, at: number, how: SpanEnd): void {
  span.durationMs = Math.max(0, at - span.startedAt);
  span.end = how;
}

/** How what was at work ended, by an event that says no more of it. */
function cutBy(event: OfsEvent): SpanEnd | undefined {
  switch (event.type) {
    case "error":
    case "turn.limited":
      return "failed";
    case "work.stopped":
      return "cancelled";
    case "runner.stopped":
      return "interrupted";
    case "runner.started":
      return event.payload.takeover === undefined ? undefined : "interrupted";
    default:
      return undefined;
  }
}

class LogReader {
  readonly spans: LogSpan[] = [];
  private turn: LogSpan | undefined;
  private command: LogSpan | undefined;
  private step: LogSpan | undefined;
  private readonly gates = new Map<string, LogSpan>();
  private readonly checkEnds: ReadonlyMap<string, number>;

  constructor(checkEnds: ReadonlyMap<string, number>) {
    this.checkEnds = checkEnds;
  }

  private add(
    event: OfsEvent,
    name: LogOperation,
    facts: Facts,
    startedAt = timeOf(event),
  ): LogSpan {
    const span: LogSpan = { id: `log-${event.seq}`, name, startedAt, facts };
    this.spans.push(span);
    return span;
  }

  /** Something the log tells once it is over, with how long it took. */
  private ran(
    event: OfsEvent,
    name: LogOperation,
    facts: Facts,
    { end, durationMs, ok }: { end: number; durationMs: number; ok: boolean },
  ): void {
    const span = this.add(event, name, facts, end - durationMs);
    endAt(span, end, ok ? "ok" : "failed");
  }

  read(event: OfsEvent): void {
    const at = timeOf(event);
    const cut = cutBy(event);
    if (cut !== undefined) {
      for (const span of [this.turn, this.command, this.step])
        if (span !== undefined) endAt(span, at, cut);
      this.turn = this.command = this.step = undefined;
    }
    switch (event.type) {
      case "turn.started":
        this.beginTurn(event);
        break;
      case "turn.completed":
        this.endTurn(event, at);
        break;
      case "check.ran":
        if (isCheckRun(event))
          this.ran(
            event,
            "check",
            { check: event.payload.name, attempt: event.payload.attempt },
            {
              end: this.checkEnds.get(event.id) ?? at,
              durationMs: event.payload.durationMs,
              ok: event.payload.passed,
            },
          );
        break;
      default:
        this.readStep(event, at);
        break;
    }
  }

  private beginTurn(event: EventOf<"turn.started">): void {
    const { kind, attempt } = event.payload;
    // The judges of a gate ask beside the turn that decides it.
    if (kind === "judge") return;
    if (this.turn !== undefined) endAt(this.turn, timeOf(event), "interrupted");
    this.turn = this.add(event, "turn", { kind, attempt });
  }

  private endTurn(event: EventOf<"turn.completed">, at: number): void {
    const { kind, durationMs } = event.payload;
    if (kind === "judge" || this.turn === undefined) return;
    const { startedAt } = this.turn;
    endAt(this.turn, Math.min(at, startedAt + (durationMs ?? at)), "ok");
    this.turn = undefined;
  }

  /** The events of the steps that are no turn and no check. */
  private readStep(event: OfsEvent, at: number): void {
    switch (event.type) {
      case "command.started":
        this.command = this.add(event, "command", {});
        break;
      case "command.ended": {
        const { durationMs, result } = event.payload;
        if (this.command === undefined) break;
        const end = Math.min(at, this.command.startedAt + durationMs);
        endAt(this.command, end, result === "fail" ? "failed" : "ok");
        this.command = undefined;
        break;
      }
      case "setup.ran": {
        const { step, durationMs, result } = event.payload;
        const ok = result === "success";
        this.ran(event, "setup", { step }, { end: at, durationMs, ok });
        break;
      }
      case "finally.started":
        this.step = this.add(event, "finally", { step: event.payload.step });
        break;
      case "finally.ended":
        if (this.step === undefined) break;
        endAt(
          this.step,
          at,
          event.payload.result === "success" ? "ok" : "failed",
        );
        this.step = undefined;
        break;
      default:
        this.readGate(event, at);
        break;
    }
  }

  private readGate(event: OfsEvent, at: number): void {
    if (event.type === "gate.opened") {
      const { gate, gateId } = event.payload;
      this.gates.set(gateId, this.add(event, "gate", { gate }));
    } else if (event.type === "gate.answered")
      this.endGate(event.payload.gateId, at, "ok");
    else if (event.type === "task.cancelled" || event.type === "task.failed")
      for (const id of this.gates.keys()) this.endGate(id, at, "cancelled");
  }

  private endGate(id: string, at: number, how: SpanEnd): void {
    const gate = this.gates.get(id);
    if (gate !== undefined) endAt(gate, at, how);
    this.gates.delete(id);
  }
}

/**
 * The spans the log tells, in log order. What has no end in it has none here either.
 * `checkEnds`: when a check ended, where that is known better than by its event.
 */
export function logSpans(
  events: readonly OfsEvent[],
  checkEnds: ReadonlyMap<string, number>,
): LogSpan[] {
  const reader = new LogReader(checkEnds);
  for (const event of events) reader.read(event);
  return reader.spans;
}
