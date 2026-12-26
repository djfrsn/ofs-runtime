/**
 * A task for the tests of `taskTimes`: one stage with a check and a gate, entered twice. The
 * first turn fails the check and is asked again; the gate is answered `rework`, then `ship`.
 *
 * The events are a real run's, in the order the executor wrote them. Their times are then set by
 * a fixed rule (`retimed`), so the numbers of a report are the same on every machine: an agent
 * turn takes a minute (one that fails, half of one), a check ten seconds, a person five minutes to answer a gate, a runner five
 * seconds to start, and every other event comes one second after the one before.
 */
import { join } from "node:path";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store, type TurnRecord } from "../../src/exec/store.js";
import type { ToolCallRecord } from "../../src/model/types.js";
import { drive, makeFactory } from "./helpers.js";

const START = Date.parse("2026-03-01T10:00:00.000Z");

/** A time `seconds` after the sample's start, as the collector writes it. */
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();

/** An `execute` tool call; with `start` and `end` (seconds) it carries its times. */
export function call(
  command: string,
  start?: number,
  end?: number,
): ToolCallRecord {
  const record: ToolCallRecord = { kind: "execute", title: command, command };
  if (start !== undefined) record.startedAt = at(start);
  if (end !== undefined) record.endedAt = at(end);
  return record;
}

const SECOND = 1000;
/** How long after the event before it an event of a type comes. */
function after(type: OfsEvent["type"]): number {
  switch (type) {
    case "turn.completed":
      return 60 * SECOND;
    case "check.ran":
      return 10 * SECOND;
    case "gate.answered":
      return 300 * SECOND;
    case "runner.started":
      return 5 * SECOND;
    // A turn that fails does so half a minute after it started.
    case "error":
      return 30 * SECOND;
    default:
      return SECOND;
  }
}

/** The event with the duration the rule gives its type, where it carries one. */
function withDuration(event: OfsEvent): OfsEvent {
  if (event.type === "turn.completed")
    return { ...event, payload: { ...event.payload, durationMs: 60 * SECOND } };
  if (event.type === "check.ran")
    return { ...event, payload: { ...event.payload, durationMs: 10 * SECOND } };
  return event;
}

/** The events with the times and durations of the rule above, in the same order. */
export function retimed(events: readonly OfsEvent[]): OfsEvent[] {
  let clock = START;
  return events.map((event) => {
    clock += after(event.type);
    return { ...withDuration(event), time: new Date(clock).toISOString() };
  });
}

/** The sample with the times of the rule: its events, and each turn's calls from its start on. */
export function timed(run: Pick<SampleRun, "events" | "turns">) {
  const events = retimed(run.events);
  const starts = events.filter((event) => event.type === "turn.started");
  const turns = run.turns.map((turn, i) => {
    const later = Date.parse(starts[i]?.time ?? "") - START;
    const moved = (time: string) =>
      new Date(Date.parse(time) + later).toISOString();
    const toolCalls = turn.toolCalls.map((one) => ({
      ...one,
      ...(one.startedAt !== undefined && { startedAt: moved(one.startedAt) }),
      ...(one.endedAt !== undefined && { endedAt: moved(one.endedAt) }),
    }));
    return { ...turn, toolCalls };
  });
  return { events, turns };
}

/** The same log as a runtime wrote it before turns carried their times. */
export function beforeTurnTimes(events: readonly OfsEvent[]): OfsEvent[] {
  return events.map((event) => {
    if (event.type !== "turn.completed") return event;
    const { durationMs, toolMs, toolCallsTimed, ...payload } = event.payload;
    void durationMs;
    void toolMs;
    void toolCallsTimed;
    return { ...event, payload };
  });
}

/** The agent of the sample: its tool calls, and the file the check looks for from the second turn on. */
const SAMPLE_RULES = [
  {
    kind: "stage" as const,
    visit: 1,
    attempt: 1,
    reply: reply.done(
      { summary: "first try" },
      // Two calls that overlap: 45 s covered, not 55.
      { toolCalls: [call("npm run check", 0, 40), call("git status", 30, 45)] },
    ),
  },
  {
    kind: "stage" as const,
    visit: 1,
    reply: reply.done(
      { summary: "second try" },
      {
        toolCalls: [call("npm run check", 0, 20)],
        files: { "ok.txt": "ok\n" },
      },
    ),
  },
  {
    kind: "stage" as const,
    reply: reply.done(
      { summary: "reworked" },
      // The same command with another run of blanks, and a call that carries no times.
      { toolCalls: [call("npm  run check", 0, 30), call("npm test")] },
    ),
  },
];

/** The sample's factory: `implement` with a check and the `ship` gate, which can send it back. */
export function timesFactory(home: string, name = "times") {
  return makeFactory({
    name,
    root: join(home, "checkouts", name),
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "builder",
          x: {
            checks: [
              {
                name: "ok",
                run: "node -e \"require('node:fs').accessSync('ok.txt')\"",
              },
            ],
          },
          gates: {
            ship: {
              prompt: "Ship the change?",
              outputs: "ship or rework",
              x: { answers: ["ship", "rework"] },
            },
          },
          to: [
            {
              to: "implement",
              when: "The ship gate was answered 'rework'.",
              x: { when: { gate: "ship", equals: "rework" } },
            },
            { to: "end", when: "The ship gate was answered 'ship'." },
          ],
        },
      },
    },
  });
}

export interface SampleRun {
  taskId: string;
  /** The events as the executor wrote them, with the machine's own times. */
  events: OfsEvent[];
  turns: TurnRecord[];
}

/** Runs the sample to its end and returns its log and its stored turns. */
export async function runTimesSample(home: string): Promise<SampleRun> {
  const factory = timesFactory(home);
  const store = Store.open(factory);
  const driver = new FakeAgent(scriptTable(SAMPLE_RULES), {
    sessions: store.sessions,
  });
  const executor = new Executor({ factory, store, driver });
  const task = executor.createTask("Do the work.");
  const { outcome } = await drive(executor, task.id, [
    { gate: "ship", choice: "rework" },
    { gate: "ship", choice: "ship" },
  ]);
  if (outcome.status !== "completed")
    throw new Error(`the sample task ended as ${outcome.status}`);
  const run = {
    taskId: task.id,
    events: store.events(task.id),
    turns: store.turns(task.id),
  };
  store.close();
  return run;
}
