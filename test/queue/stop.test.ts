// @module-tag ordinary
/** Which tasks that failed stop the queue (`src/queue/stop.ts`). */
import { expect, it } from "vitest";
import { type NewEvent, newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import type { TaskStatus } from "../../src/exec/store.js";
import { pause } from "../../src/queue/pause.js";
import { stopQueue } from "../../src/queue/write.js";
import { useTemp } from "../runtime/helpers.js";
import { openQueue } from "./helpers.js";

const temp = useTemp();
const MINUTE = 60_000;
const position = {
  stack: [],
  phase: { kind: "edges" as const, attempt: 1 },
};

/** A queue whose tasks start, fail and go on as the test says. */
function started() {
  const q = openQueue(temp("stop"));
  q.lane("Main");
  const append = (id: string, ...events: NewEvent[]) =>
    q.store.append(id, events, { runId: rootRunId(id) });
  const goes = (id: string, status: TaskStatus, ...events: NewEvent[]) =>
    append(
      id,
      ...events,
      newEvent("step.committed", { step: "test", status, position }),
    );
  /** `byHand`: nobody but a person started it. */
  const start = (key: string, byHand = false) => {
    const id = q.store.newTaskId();
    const created = { request: key, ticket: key, position };
    append(
      id,
      newEvent("task.created", created),
      ...(byHand
        ? []
        : [
            newEvent("queue.started", {
              key,
              lane: "Main",
              why: "owed",
              by: "alone",
              running: 0,
              slots: 1,
              used: 0,
              total: 1,
            }),
          ]),
    );
    return {
      id,
      fails: (reason = "no npm") =>
        goes(id, "failed", newEvent("task.failed", { reason, step: "turn" })),
      errs: (message: string) =>
        append(id, newEvent("error", { during: "turn", message })),
      goes: (status: TaskStatus) => goes(id, status),
      /** The turn that met the error is begun once more. */
      retries: () =>
        append(
          id,
          newEvent("turn.started", {
            kind: "stage",
            sessionKey: `${id}:implementer`,
            attempt: 2,
          }),
        ),
    };
  };
  return { ...q, start, stops: () => stopQueue(q.store) };
}

it("AC2: two that fail soon after their start stop the queue, which says why until it is resumed", () => {
  const q = started();
  const a = q.start("X-a");
  a.fails();
  expect(q.stops()).toBeUndefined();
  q.later(9 * MINUTE);
  const b = q.start("X-b");
  b.fails("no disk\nmore");
  const why = `the last 2 tasks it started failed or could not go on within 10 minutes of their start: X-a as ${a.id} (no npm) and X-b as ${b.id} (no disk). Look at them, then run ofs queue resume`;
  expect(q.stops()).toBe(why);
  expect(q.view()).toMatchObject({ paused: true, stopped: why });
  // Said once, whoever looks again.
  expect(q.stops()).toBeUndefined();
  const { version } = q.view();
  q.later(MINUTE);
  q.act("resume", (queue, by) => pause(queue, by, {}, false), "s1", version);
  expect(q.view().paused).toBe(false);
  expect(q.view().stopped).toBeUndefined();
  // Those two count no more; the next two do.
  expect(q.stops()).toBeUndefined();
  q.start("X-c").fails();
  expect(q.stops()).toBeUndefined();
  q.start("X-d").fails();
  expect(q.stops()).toContain("X-c as");
});

it("AC2: a run that is tried again and again counts as failed, until it goes on", () => {
  const q = started();
  const a = q.start("X-a");
  a.errs("the agent is not signed in");
  q.later(30 * MINUTE);
  a.errs("the agent is not signed in");
  const b = q.start("X-b");
  b.errs("the agent is not signed in");
  b.goes("running");
  expect(q.stops()).toBeUndefined();
  b.errs("the agent is not signed in");
  expect(q.stops()).toContain("(the agent is not signed in)");
});

it("AC3: an error that a retry got past is no failure, also before the retry has ended a step", () => {
  const q = started();
  const a = q.start("X-a");
  a.errs("the network is gone");
  a.retries();
  q.start("X-b").fails();
  expect(q.stops()).toBeUndefined();
  // It works for longer than a task that fails soon.
  q.later(11 * MINUTE);
  expect(q.stops()).toBeUndefined();
  a.goes("running");
  q.start("X-c").fails();
  // Those two are in a row by themselves.
  expect(q.stops()).toContain("X-b as");
});

it("AC3: a retry that meets the same error is a failure still", () => {
  const q = started();
  const a = q.start("X-a");
  a.errs("the agent is not signed in");
  a.retries();
  q.start("X-b").fails();
  expect(q.stops()).toBeUndefined();
  a.errs("the agent is not signed in");
  expect(q.stops()).toContain("(the agent is not signed in)");
});

it("AC2: a task that no agent may do counts as one that could not go on", () => {
  const q = started();
  for (const key of ["X-a", "X-b"]) {
    expect(q.stops()).toBeUndefined();
    const { id } = q.start(key);
    const passed = [{ harness: "antigravity", model: "" }];
    const reason = "no agent is named";
    q.store.append(id, [newEvent("agent.passed_over", { passed, reason })], {
      runId: rootRunId(id),
    });
  }
  expect(q.stops()).toContain("(no agent is named)");
});

it("AC2: only failures in a row count, by the order of the starts", () => {
  const between: [string, (q: ReturnType<typeof started>) => void][] = [
    ["one at its gate", (q) => q.start("X-m").goes("waiting_gate")],
    [
      "one that failed late",
      (q) => {
        const late = q.start("X-m");
        q.later(11 * MINUTE);
        late.fails();
      },
    ],
    [
      "one that has run for a while",
      (q) => {
        q.start("X-m").goes("running");
        q.later(11 * MINUTE);
      },
    ],
  ];
  for (const [what, does] of between) {
    const q = started();
    q.start("X-a").fails();
    does(q);
    q.start("X-b").fails();
    expect(q.stops(), what).toBeUndefined();
  }
  // These say nothing of whether starting helps.
  const q = started();
  q.start("X-a").fails();
  q.start("X-m").goes("running");
  q.start("X-n").goes("cancelled");
  q.start("X-o", true).goes("completed");
  q.start("X-b").fails();
  expect(q.stops()).toContain("X-b as");
});

it("what failed while the queue was paused by hand does not stop it when it is resumed", () => {
  const q = started();
  q.act("pause", (queue, by) => pause(queue, by, {}, true));
  q.start("X-a").fails();
  q.start("X-b").fails();
  expect(q.stops()).toBeUndefined();
  expect(q.view().stopped).toBeUndefined();
  q.later(MINUTE);
  q.act("resume", (queue, by) => pause(queue, by, {}, false));
  expect(q.stops()).toBeUndefined();
});
