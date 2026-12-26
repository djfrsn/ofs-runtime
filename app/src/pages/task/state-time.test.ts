// @module-tag ordinary
/** What the one time beside a task's state counts from, and how it is written. */
import { expect, test } from "vitest";
import { minutesAgo } from "../../data/made-up.ts";
import { readTaskAnswer, type TaskData } from "./reads.ts";
import { STATES, taskPath } from "./seed.ts";
import { agoWords, forWords, timeWords } from "./state-time.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test("a time that goes on has seconds, minutes, hours with minutes, or days", () => {
  expect(
    [-5, 45_000, 7.9 * MINUTE, 92 * MINUTE, 2 * HOUR, DAY, 3.5 * DAY].map(
      forWords,
    ),
  ).toEqual([
    "for 0s",
    "for 45s",
    "for 7m",
    "for 1h 32m",
    "for 2h",
    "for 1 day",
    "for 3 days",
  ]);
});

test("a time that is over has its largest part", () => {
  expect(
    [-5, 45_000, 12 * MINUTE, 92 * MINUTE, DAY, 3.5 * DAY].map(agoWords),
  ).toEqual([
    "just now",
    "just now",
    "12m ago",
    "1h ago",
    "1 day ago",
    "3 days ago",
  ]);
});

const { at, answers } = STATES.running;
const { task: RUNNING } = readTaskAnswer(
  answers.get(taskPath(at.slice("tasks/".length))),
);
const said = (other: Partial<TaskData>) =>
  timeWords({ ...RUNNING, ...other }, Date.parse(minutesAgo(0)));
const gate = (openedAt: string) => ({
  id: "g-1",
  stage: "review",
  gate: "ship",
  question: "Ship?",
  presented: "",
  openedAt,
  answerCommands: [],
});

test("a task that runs counts from the start of the run that holds now, however often it waited since", () => {
  const started = { createdAt: minutesAgo(500), statusSince: minutesAgo(3) };
  expect(said({ ...started, runSince: minutesAgo(92) })).toBe("for 1h 32m");
  // A server of an older version says only when the task was made.
  expect(said({ ...started, runSince: undefined })).toBe("for 8h 20m");
});

test("a task that waits on a person counts from the wait that is on now", () => {
  const waits = { status: "waiting_gate", createdAt: minutesAgo(500) } as const;
  const gates = [gate(minutesAgo(7)), gate(minutesAgo(5))];
  // It waited at another gate before, without a step between.
  expect(
    said({ ...waits, openGates: gates, statusSince: minutesAgo(90) }),
  ).toBe("for 7m");
  // Retried at a gate that was opened long before: the wait began again with the retry.
  expect(
    said({
      ...waits,
      openGates: [gate(minutesAgo(300))],
      statusSince: minutesAgo(4),
    }),
  ).toBe("for 4m");
  // A merge a person has to make: the command that looks for it sets the status again each time.
  expect(
    said({
      status: "waiting_retry",
      statusSince: minutesAgo(0),
      doing: { kind: "merge", since: minutesAgo(33) },
    }),
  ).toBe("for 33m");
});

test("a paused, a held and a queued task count from when that began, and one with no such record has no time", () => {
  const offline = { kind: "offline" } as const;
  expect(said({ doing: { ...offline, since: minutesAgo(6) } })).toBe("for 6m");
  expect(said({ doing: offline })).toBeUndefined();
  const hold = { kind: "no-agent", message: "No agent" };
  expect(said({ holds: [{ ...hold, since: minutesAgo(9) }] })).toBe("for 9m");
  expect(said({ holds: [hold] })).toBeUndefined();
  // Retried two minutes ago.
  expect(
    said({
      status: "queued",
      createdAt: minutesAgo(500),
      statusSince: minutesAgo(2),
    }),
  ).toBe("for 2m");
});

test("a task that ended counts from its end, and one a person landed from that", () => {
  const ended = { finishedAt: minutesAgo(90), statusSince: minutesAgo(90) };
  for (const status of ["completed", "failed", "cancelled"] as const) {
    expect(said({ status, ...ended })).toBe("1h ago");
    expect(said({ status, ...ended, finishedAt: undefined })).toBe("1h ago");
  }
  expect(
    said({ status: "failed", ...ended, finishedByHand: { at: minutesAgo(2) } }),
  ).toBe("2m ago");
});
