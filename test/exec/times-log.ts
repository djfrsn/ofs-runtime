/**
 * Task logs written by hand for the tests of where a task's time went (`src/exec/times.ts`): each
 * event at a second the test names, with the payload the executor writes.
 */
import { expect } from "vitest";
import type { TimedTurn } from "../../src/exec/command-times.js";
import {
  EVENT_SCHEMA_VERSION,
  newEvent,
  type EventType,
  type OfsEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import type { Phase } from "../../src/exec/position.js";
import type { AttemptTimes, TaskTimes } from "../../src/exec/times.js";
import type { ToolCallRecord } from "../../src/model/types.js";

export const BEGAN = Date.parse("2026-03-01T10:00:00.000Z");

/** The ISO time of a second of the log. */
export const at = (second: number): string =>
  new Date(BEGAN + second * 1000).toISOString();

const NO_TEXT = { sha256: "", size: 0 };

/** A command of an agent from one second to another; without an end it still runs. */
export function ran(
  command: string,
  start: number,
  end?: number,
): ToolCallRecord {
  const call: ToolCallRecord = { kind: "execute", title: command, command };
  call.startedAt = at(start);
  call.status = end === undefined ? "in_progress" : "completed";
  if (end !== undefined) call.endedAt = at(end);
  return call;
}

export const checksOf = (stage: string, visit = 1): Phase => ({
  kind: "checks",
  stage,
  visit,
  attempt: 1,
  requested: [],
  index: 0,
  outputs: {},
});

export class TimesLog {
  readonly events: OfsEvent[] = [];
  readonly turns: TimedTurn[] = [];
  private second = 0;
  private stage: string | undefined;
  private visit = 1;
  private attempt = 1;

  /** Moves the clock to a second of the log. */
  at(second: number): this {
    this.second = second;
    return this;
  }

  write<T extends EventType>(type: T, payload: PayloadMap[T]): this {
    const seq = this.events.length + 1;
    this.events.push({
      ...newEvent(type, payload),
      schemaVersion: EVENT_SCHEMA_VERSION,
      id: `e-${seq}`,
      seq,
      time: at(this.second),
      factoryId: "f",
      taskId: "t",
      runId: "t/root",
      ...(this.stage !== undefined && { stage: this.stage }),
    });
    return this;
  }

  runner(): this {
    return this.write("runner.started", { runner: "r" });
  }

  stopped(): this {
    return this.write("runner.stopped", { runner: "r", status: "running" });
  }

  enter(stage: string, visit = 1): this {
    Object.assign(this, { stage, visit, attempt: 1 });
    return this.write("stage.started", {
      visit,
      kind: "leaf",
      mode: "inline",
      headCommit: null,
      baseCommit: null,
    });
  }

  step(phase: Phase = { kind: "done" }): this {
    return this.write("step.committed", {
      step: "made-up",
      status: "running",
      position: { stack: [], phase },
    });
  }

  turn(attempt = 1): this {
    this.attempt = attempt;
    return this.write("turn.started", {
      kind: "stage",
      sessionKey: "t/s",
      attempt,
      visit: this.visit,
    });
  }

  /** The turn returns after `seconds`; without `calls` as one that recorded no times. */
  returned(seconds: number, calls?: ToolCallRecord[]): this {
    this.turns.push({
      sessionKey: "t/s",
      kind: "stage",
      toolCalls: calls ?? [{ kind: "execute", title: "x", command: "x" }],
    });
    return this.write("turn.completed", {
      kind: "stage",
      sessionKey: "t/s",
      attempt: this.attempt,
      visit: this.visit,
      prompt: NO_TEXT,
      reply: NO_TEXT,
      toolCalls: calls?.length ?? 1,
      durationMs: seconds * 1000,
      ...(calls !== undefined && { toolMs: 0 }),
      usage: {},
    });
  }

  waited(
    kind: "check" | "command" | "exec",
    seconds: number,
    since?: number,
  ): this {
    return this.write("work.waited", {
      visit: this.visit,
      kind,
      name: kind,
      units: 1,
      size: 1,
      waitedMs: seconds * 1000,
      behind: [{ label: "the suite", units: 1 }],
      ...(since !== undefined && { startedAt: at(since) }),
    });
  }

  check(seconds: number): this {
    return this.write("check.ran", {
      visit: this.visit,
      attempt: this.attempt,
      name: "suite",
      command: "npm test",
      passed: true,
      exitCode: 0,
      timedOut: false,
      durationMs: seconds * 1000,
      output: NO_TEXT,
    });
  }

  command(): this {
    return this.write("command.started", {
      visit: this.visit,
      shell: "sh",
      command: "node forge.mjs",
      outputsFile: "outputs.json",
    });
  }

  commandEnded(seconds: number, result: "success" | "retry"): this {
    return this.write("command.ended", {
      visit: this.visit,
      exitCode: result === "success" ? 0 : 75,
      timedOut: false,
      durationMs: seconds * 1000,
      result,
      output: NO_TEXT,
    });
  }

  askAgain(second: number): this {
    return this.write("command.retry_scheduled", {
      visit: this.visit,
      run: 1,
      exitCode: 75,
      intervalSeconds: 30,
      dueAt: at(second),
      firstStartedAt: at(0),
    });
  }

  gate(gateId = "g-1"): this {
    return this.write("gate.opened", {
      gateId,
      gate: "ship",
      mode: "completion",
      prompt: "Ship it?",
      expectedOutputs: "ship",
      presented: "",
    });
  }

  answered(gateId = "g-1"): this {
    return this.write("gate.answered", {
      gateId,
      gate: "ship",
      choice: "ship",
      by: "human",
      channel: "cli",
    });
  }
}

const second = (time: string) => (Date.parse(time) - BEGAN) / 1000;

/** The stretches as `kind start length` in seconds; one without an end as `kind start ...`. */
const shown = ({ stretches }: AttemptTimes): string[] =>
  stretches.map(
    ({ kind, start, ms }) =>
      `${kind} ${second(start)} ${ms === undefined ? "..." : ms / 1000}`,
  );

/** The attempts of every visit, by `stage #visit/attempt`; the time before the first as `-`. */
export const shownByAttempt = (times: TaskTimes) =>
  Object.fromEntries(
    [times.beforeFirstStage, ...times.visits].flatMap(
      ({ stage, visit, attempts }) =>
        attempts
          .filter(({ stretches }) => stretches.length > 0)
          .map((one) => [
            stage === undefined ? "-" : `${stage} #${visit}/${one.attempt}`,
            shown(one),
          ]),
    ),
  );

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** What holds for every task: each millisecond is in one stretch, and the sums are exact. */
export function expectWhole(times: TaskTimes): void {
  const rows = [times.beforeFirstStage, ...times.visits];
  const end = Date.parse(times.reportedAt ?? times.endedAt ?? "");
  const length = ({ start, ms }: AttemptTimes["stretches"][number]) =>
    ms ?? end - Date.parse(start);
  for (const row of rows) {
    for (const { stretches, ms } of row.attempts)
      expect(sum(stretches.map(length))).toBe(ms);
    expect(sum(row.attempts.map(({ ms }) => ms))).toBe(row.wallMs);
    expect(sum(Object.values(row.kinds))).toBe(row.wallMs);
  }
  expect(sum(rows.map(({ wallMs }) => wallMs))).toBe(times.task.wallMs);
  expect(sum(Object.values(times.task.kinds))).toBe(times.task.wallMs);
  // Laid end to end they are the task, from its first event to its end: no gap and no overlap.
  let next = Date.parse(times.startedAt ?? "");
  const all = rows
    .flatMap(({ attempts }) => attempts)
    .flatMap(({ stretches }) => stretches)
    .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
  for (const stretch of all) {
    expect(Date.parse(stretch.start)).toBe(next);
    next += length(stretch);
  }
  expect(next).toBe(end);
  const open = all.filter(({ ms }) => ms === undefined);
  expect(open).toEqual(times.reportedAt === undefined ? [] : [all.at(-1)]);
}
