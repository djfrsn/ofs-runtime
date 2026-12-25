/** How the Automations page says spans of time, a schedule and a poll. */
import { expect, test } from "vitest";
import type { AutomationData, PollData } from "./reads.ts";
import {
  agoWords,
  clockWords,
  dueWords,
  everyWords,
  firesWords,
  lastFacts,
  nextWords,
  pollWords,
  secondsWords,
  spanWords,
  waitingWords,
} from "./words.ts";

const NOW = "2026-01-15T10:42:00.000Z";
const two = (part: number) => String(part).padStart(2, "0");
const at = (seconds: number) =>
  new Date(Date.parse(NOW) + seconds * 1000).toISOString();

const POLL: PollData = {
  at: at(-120),
  result: "ok",
  exitCode: 0,
  items: 3,
  new: 1,
  started: [{ key: "a", taskId: "t-1" }],
  held: [],
  refused: [],
  skipped: [],
};

const AUTOMATION: AutomationData = {
  name: "issues",
  about: "",
  file: "automations/issues/automation.md",
  kind: "poll",
  enabled: true,
  fires: true,
  schedule: ["*/5 * * * *"],
  hooks: [],
  failedInRow: 0,
  failedInRowAtLeast: false,
};

test("a span is said in its two largest parts at most, and never as less than nothing", () => {
  expect(spanWords(40_000)).toBe("40s");
  expect(spanWords(100_000)).toBe("1m");
  expect(spanWords(100_000, true)).toBe("1m 40s");
  expect(spanWords(120_000, true)).toBe("2m");
  expect(spanWords(15 * 60_000 + 5000, true)).toBe("15m");
  expect(spanWords(125 * 60_000)).toBe("2h 5m");
  expect(spanWords(120 * 60_000)).toBe("2h");
  expect(spanWords(3 * 24 * 3_600_000 + 5)).toBe("3d");
  expect(spanWords(-5)).toBe("0s");
  expect(agoWords(at(-100), NOW, true)).toBe("1m 40s ago");
  expect(dueWords(at(200), NOW)).toBe("In 3m");
  expect(dueWords(at(-1), NOW)).toBe("Due now");
  expect(secondsWords(86_400)).toBe("24h");
  expect(secondsWords(600)).toBe("10m");
  expect(secondsWords(45)).toBe("45s");
});

test("a schedule that is every so often says so, and any other stands as it is written, in UTC", () => {
  expect(everyWords("*/5 * * * *")).toBe("every 5m");
  expect(everyWords("0 */6 * * *")).toBe("every 6h");
  expect(everyWords("@hourly")).toBe("every hour");
  expect(everyWords("0 * * * *")).toBe("every hour");
  expect(everyWords("@daily")).toBe("every day");
  expect(everyWords("@weekly")).toBe("every week");
  expect(everyWords("* * * * *")).toBe("every minute");
  expect(everyWords("0 9 * * 1-5")).toBe("0 9 * * 1-5 UTC");
});

test("what fires an automation is its kind and the first of its times", () => {
  expect(firesWords(AUTOMATION)).toBe("Poll · every 5m");
  expect(
    firesWords({ ...AUTOMATION, schedule: ["@daily", "0 9 * * 1", "@weekly"] }),
  ).toBe("Poll · every day and 2 more");
  expect(firesWords({ ...AUTOMATION, kind: "schedule" })).toBe(
    "Schedule · every 5m",
  );
  expect(
    firesWords({
      ...AUTOMATION,
      kind: "hook",
      schedule: [],
      hooks: ["github push"],
    }),
  ).toBe("Hook · github push");
  expect(firesWords({ ...AUTOMATION, kind: "none", schedule: [] })).toBe(
    "No trigger",
  );
});

test("a poll says what it saw and did, and a failed one why", () => {
  expect(pollWords(POLL)).toBe("3 items · 1 new · started 1");
  expect(
    pollWords({
      ...POLL,
      items: 1,
      new: 0,
      started: [],
      refused: [{ key: "b", reason: "no slot" }],
      held: ["c", "d"],
      skipped: [{ key: "e", by: "robin/r-1" }],
    }),
  ).toBe(
    "1 item · 0 new · started 0 · refused 1 · held 2 · claimed elsewhere 1",
  );
  expect(pollWords({ ...POLL, result: "failed", reason: "exit 3" })).toBe(
    "failed: exit 3",
  );
  expect(pollWords({ ...POLL, result: "failed" })).toBe("failed");
});

test("the last poll and the next one, or why there is none", () => {
  const { lastPoll: _, ...never } = { lastPoll: POLL, ...AUTOMATION };
  expect(lastFacts(never, NOW)).toEqual([
    { label: "Last poll", value: "Never" },
  ]);
  const none = { ...POLL, started: [] };
  expect(lastFacts({ ...AUTOMATION, lastPoll: none }, NOW)).toEqual([
    { label: "Last poll", value: "2m ago · 3 items · 1 new · started 0" },
  ]);
  // A task was started by a poll that is kept, not the last one: when that was, and its key.
  const earlier = {
    ...POLL,
    at: at(-600),
    started: [
      { key: "#88", taskId: "t-88" },
      { key: "#89", taskId: "t-89" },
    ],
  };
  const task = {
    label: "Last task",
    value: `10m ago · ${clockWords(at(-600), NOW)} · 1 new · started #88 and 1 more`,
  };
  expect(
    lastFacts({ ...AUTOMATION, lastPoll: none, lastTask: earlier }, NOW),
  ).toEqual([task]);
  // A failed last poll is said before the task an earlier one started, which stands after it.
  expect(
    lastFacts(
      {
        ...AUTOMATION,
        lastPoll: { ...POLL, result: "failed", reason: "exit 3" },
        lastTask: earlier,
      },
      NOW,
    ),
  ).toEqual([
    {
      label: "Last poll",
      value: "2m ago · failed: exit 3",
      tone: "fail",
      detail: "exit 3",
    },
    task,
  ]);

  const due = { ...AUTOMATION, nextDue: at(180) };
  expect(nextWords(due, true, NOW)).toEqual({
    value: `In 3m · ${clockWords(at(180), NOW)}`,
  });
  expect(nextWords(due, false, NOW).value).toBe("Not polled: no runner");
  expect(nextWords(AUTOMATION, true, NOW).value).toBe(
    "No time its schedule names",
  );
  expect(
    nextWords({ ...due, enabled: false, fires: false }, true, NOW).value,
  ).toBe("Switched off in its file");
  expect(nextWords({ ...due, fires: false }, true, NOW).value).toBe(
    "Not polled: its poll does not validate",
  );
});

test("a schedule says when it last started its task and who asked, and why it starts none", () => {
  const nightly: AutomationData = { ...AUTOMATION, kind: "schedule" };
  expect(lastFacts(nightly, NOW)).toEqual([
    { label: "Last start", value: "Never" },
  ]);
  const start: PollData = { ...POLL, ran: "task" };
  expect(
    lastFacts({ ...nightly, lastPoll: start, lastTask: start }, NOW),
  ).toEqual([
    { label: "Last task", value: `2m ago · ${clockWords(at(-120), NOW)}` },
  ]);
  const asked = {
    ...start,
    asked: { kind: "person", name: "sam", via: "cli" },
  };
  expect(
    lastFacts({ ...nightly, lastPoll: asked, lastTask: asked }, NOW)[0]?.value,
  ).toMatch(/ · asked for by sam$/);
  expect(nextWords(nightly, false, NOW).value).toBe("Not started: no runner");
  expect(nextWords({ ...nightly, fires: false }, true, NOW).value).toBe(
    "Never: its schedule cannot be read",
  );
  expect(
    nextWords({ ...nightly, kind: "hook", fires: false }, true, NOW),
  ).toEqual({ value: "Not built yet: only when asked", tone: "warn" });
  expect(
    nextWords({ ...nightly, kind: "none", fires: false }, true, NOW).value,
  ).toBe("Only when asked");
});

test("a request that waits says who asked and what it waits for", () => {
  expect(waitingWords(AUTOMATION, true, NOW)).toBeUndefined();
  const asked = {
    ...AUTOMATION,
    asked: { at: NOW, by: { kind: "agent", name: "agent", via: "cli" } },
  };
  const who = `${clockWords(NOW, NOW)} by an agent`;
  expect(waitingWords(asked, true, NOW)).toEqual({
    value: `${who} · runs at the runner's next look`,
  });
  expect(waitingWords(asked, false, NOW)).toEqual({
    value: `${who} · nothing starts until a runner is on`,
    tone: "warn",
  });
});

test("a time of today is its clock, and one of another day has the day before it", () => {
  const now = new Date(2026, 0, 15, 14, 50);
  const today = new Date(2026, 0, 15, 9, 5);
  expect(clockWords(today.toISOString(), now.toISOString())).toBe(
    `${two(today.getHours())}:${two(today.getMinutes())}`,
  );
  const before = new Date(2026, 0, 13, 9, 5);
  expect(clockWords(before.toISOString(), now.toISOString())).toBe(
    "Jan 13 09:05",
  );
  expect(clockWords("no time", NOW)).toBe("no time");
});
