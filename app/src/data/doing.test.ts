// @module-tag ordinary
/** Each state of a task in words, and that nothing is said that the server does not say. */
import { expect, test } from "vitest";
import { nowWords } from "./doing.ts";
import { isPaused } from "./under-way.ts";
import { Doing, type DoingData, type StandingTask } from "./doing-facts.ts";
import { timeText } from "../kit/format.ts";

const NOW = "2026-01-15T10:42:00.000Z";
const before = (seconds: number) =>
  new Date(Date.parse(NOW) - seconds * 1000).toISOString();
const MINUTE = 60;
const HOUR = 60 * MINUTE;

const say = (task: Partial<StandingTask>) =>
  nowWords({ status: "running", stage: "implement", ...task }, NOW);

const doing = (now: DoingData, task: Partial<StandingTask> = {}) =>
  say({ ...task, doing: now });

const AGENT = {
  kind: "agent",
  since: before(14 * MINUTE),
  worker: "implementer",
  adapter: "claude-code",
  model: "claude-opus-5-6",
} as const;
const TESTS = { kind: "execute", what: "npm test" } as const;
const WHO = {
  text: "Implementer · Opus 5.6",
  adapter: "claude-code",
  model: AGENT.model,
};

test("an agent at work: for how long, its newest action with its age, and who", () => {
  expect(doing({ ...AGENT, call: { ...TESTS, at: before(8) } })).toEqual({
    tone: "run",
    icon: "agent",
    state: "Agent working",
    time: "14m",
    now: "Running tests · 8s ago",
    who: WHO,
  });
  // One that ended is as old as its end.
  expect(
    doing({
      ...AGENT,
      call: { ...TESTS, at: before(200), endedAt: before(90) },
    }).now,
  ).toBe("Ran tests · 1m ago");
  expect(doing({ ...AGENT, call: TESTS }).now).toBe("Running tests");
  expect(doing({ ...AGENT, since: before(20) }).now).toBe("No action yet");
});

test("an agent that did nothing for five minutes is quiet, and one whose command still runs is not", () => {
  const call = { ...TESTS, at: before(9 * MINUTE) };
  expect(
    doing({ ...AGENT, call: { ...call, endedAt: before(6 * MINUTE) } }),
  ).toEqual({
    tone: "quiet",
    icon: "quiet",
    state: "Agent quiet",
    time: "6m",
    now: "Last ran tests",
    who: { ...WHO, text: "Implementer · Opus 5.6 · turn 14m" },
  });
  expect(doing({ ...AGENT, call }).state).toBe("Agent working");
  expect(doing(AGENT)).toMatchObject({
    state: "Agent quiet",
    time: "14m",
    now: "No action yet",
  });
});

test("why an agent works again, and which round a review is", () => {
  const check = { kind: "check", name: "browser", attempt: 2 } as const;
  expect(doing({ ...AGENT, again: { ...check, of: 3 } })).toMatchObject({
    state: "Fixing a failed check",
    now: "browser · attempt 2/3",
    who: WHO,
  });
  expect(doing({ ...AGENT, again: check }).now).toBe("browser · attempt 2");
  expect(
    doing({ ...AGENT, again: { kind: "review", points: 3 } }),
  ).toMatchObject({ state: "Sent back by review", now: "3 points" });
  expect(doing({ ...AGENT, again: { kind: "review", points: 1 } }).now).toBe(
    "1 point",
  );
  expect(doing({ ...AGENT, again: { kind: "review" } }).now).toBeUndefined();
  expect(
    doing({ ...AGENT, again: { kind: "stage", from: "early_result" } }),
  ).toMatchObject({ state: "Sent back", now: "From Early result", who: WHO });
  expect(doing({ ...AGENT, round: 2 })).toMatchObject({
    icon: "review",
    state: "In review",
    now: "Round 2",
  });
});

test("the checks of a stage: one, or how many of how many", () => {
  const checks = { kind: "checks", since: before(120), name: "unit" } as const;
  expect(doing({ ...checks, done: 2, of: 3 })).toMatchObject({
    state: "Checks running",
    time: "2m",
    now: "unit",
    count: { done: 2, of: 3 },
  });
  const one = doing({ ...checks, done: 0, of: 1 });
  expect([one.state, one.count]).toEqual(["Check running", undefined]);
  // How many there are is not always known: no figure is made up.
  const some = doing({ ...checks, done: 1 });
  expect([some.state, some.count]).toEqual(["Checks running", undefined]);
});

const checked = (states: readonly string[], unread?: number) => ({
  number: 1,
  state: "open" as const,
  base: "main",
  checks: states.map((state, at) => ({
    name: `c${at}`,
    state: state === "running" ? ("running" as const) : ("passed" as const),
  })),
  unread,
});

test("the checks of a pull request are counted only where all of them were read", () => {
  const now = { kind: "pull-checks", since: before(420) } as const;
  const four = ["passed", "passed", "passed", "running"];
  expect(doing(now, { pull: checked(four) })).toMatchObject({
    state: "Waiting for GitHub checks",
    count: { done: 3, of: 4 },
  });
  expect(doing(now, { pull: checked(four, 2) }).count).toBeUndefined();
  expect(doing(now, { pull: checked([]) }).count).toBeUndefined();
  expect(doing(now).count).toBeUndefined();
  expect(doing({ ...now, again: "browser-linux" })).toMatchObject({
    state: "Waiting for GitHub checks",
    now: "Rerun: browser-linux",
  });
});

test("on the way to the base branch", () => {
  const since = before(11 * MINUTE);
  const pull = checked([]);
  expect(
    doing({ kind: "land-wait", since, after: "Round prices" }),
  ).toMatchObject({
    state: "Waiting for landing slot",
    now: "After: Round prices",
  });
  expect(
    doing({ kind: "land-wait", since, note: "in the merge queue" }).now,
  ).toBe("In the merge queue");
  expect(doing({ kind: "land-wait", since }).now).toBeUndefined();
  expect(
    doing({ kind: "landing", since, checking: true }, { pull }),
  ).toMatchObject({ state: "Landing", now: "Checks on newest main" });
  expect(doing({ kind: "landing", since }, { pull }).now).toBeUndefined();
  expect(doing({ kind: "landed", since: before(5) }, { pull })).toMatchObject({
    tone: "ok",
    state: "Landed",
    time: "just now",
    now: "Pushed to main",
  });
});

test("what it waits for: the machine, a limit, another run", () => {
  const since = before(38 * MINUTE);
  expect(doing({ kind: "machine", since, next: "browser" })).toMatchObject({
    tone: "wait",
    state: "Waiting for local machine",
    now: "Next: browser",
  });
  const limit = {
    kind: "limit",
    since,
    adapter: "claude-code",
    what: "weekly limit",
  } as const;
  const later = new Date(Date.parse(NOW) + HOUR * 1000).toISOString();
  const at = timeText(later).slice(11, 16);
  expect(doing({ ...limit, resetsAt: later })).toMatchObject({
    state: "Waiting for usage limit",
    time: "38m",
    now: `Resumes ${at}`,
    who: { text: "Claude Code · weekly limit", adapter: "claude-code" },
  });
  // Nobody said until when: only that it is tried again is known.
  expect(doing(limit, { retryDueAt: later }).now).toBe(`Tries again ${at}`);
  expect(doing(limit).now).toBeUndefined();
  // Nor is a time promised that has passed.
  expect(doing({ ...limit, resetsAt: before(1) }).now).toBeUndefined();
  expect(doing(limit, { retryDueAt: NOW }).now).toBeUndefined();
  const days = new Date(Date.parse(NOW) + 50 * HOUR * 1000).toISOString();
  expect(doing({ ...limit, resetsAt: days }).now).toBe(
    `Resumes ${timeText(days).slice(5, 16)}`,
  );
  expect(doing({ kind: "command", since, note: "the build" })).toMatchObject({
    state: "Waiting for next attempt",
    now: "the build",
  });
  expect(doing({ kind: "command", since })).toMatchObject({
    state: "Command running",
    now: "Implement",
  });
});

test("only what waits on the reader is filled, and it has the question", () => {
  const gate = {
    kind: "gate",
    since: before(6 * MINUTE),
    question: "Ship this change?",
  } as const;
  expect(doing(gate, { status: "waiting_gate" })).toEqual({
    tone: "you",
    icon: "you",
    state: "Waiting on you",
    time: "6m",
    now: "Ship this change?",
  });
  expect(doing({ kind: "merge", since: before(6) })).toMatchObject({
    tone: "you",
    state: "Waiting on you",
    now: "Merge the pull request?",
  });
  expect(say({ status: "waiting_gate" }).tone).toBe("you");
  // What holds it goes before the gate: an answer would not move it.
  expect(
    doing(gate, { status: "waiting_gate", holds: [{ message: "No agent" }] }),
  ).toMatchObject({ tone: "held", state: "Held", now: "No agent" });
});

test("AC1: a queued task says what it waits for, a slot or a runner", () => {
  const queued = { status: "queued", statusSince: before(120) };
  expect(say(queued)).toEqual({
    tone: "quiet",
    icon: "queued",
    state: "Queued",
    time: "2m",
    now: "Waiting for a runner slot",
  });
  expect(doing({ kind: "offline" }, queued)).toMatchObject({
    tone: "warn",
    state: "Queued",
    now: "Runner offline",
  });
  // Since when a task that was running stands still is said on its own page.
  expect(doing({ kind: "offline" })).toEqual({
    tone: "warn",
    icon: "offline",
    state: "Paused",
    now: "Runner stopped · resumes from last step",
    detail: "Runner stopped · resumes from last step",
  });
});

test("without a runner only what was running is paused: what waits or is held keeps its state", () => {
  const offline = { kind: "offline" } as const;
  expect(isPaused({ status: "running", doing: offline })).toBe(true);
  expect(isPaused({ status: "running" })).toBe(false);
  expect(
    isPaused({ status: "running", doing: offline, holds: [{ message: "" }] }),
  ).toBe(false);
  for (const status of ["queued", "waiting_gate", "waiting_retry"])
    expect(isPaused({ status, doing: offline })).toBe(false);
  expect(doing(offline, { status: "waiting_retry" })).toMatchObject({
    state: "Waiting for next attempt",
  });
});

test("how it ended", () => {
  const finishedAt = before(2 * HOUR);
  const failed = { status: "failed", finishedAt };
  expect(
    doing({ kind: "check-failed", name: "browser", attempts: 3 }, failed),
  ).toMatchObject({
    tone: "fail",
    state: "Failed",
    time: "2h ago",
    now: "browser · 3/3 attempts",
  });
  expect(say({ ...failed, failureReason: "the limit\nmore" }).now).toBe(
    "the limit",
  );
  expect(say(failed).now).toBeUndefined();
  const cancelled = { status: "cancelled", finishedAt: before(30 * HOUR) };
  expect(
    doing({ kind: "cancelled", reason: "Not needed", by: "sam" }, cancelled),
  ).toMatchObject({
    state: "Cancelled",
    time: "yesterday",
    now: "Not needed",
    who: { text: "sam", kind: "person" },
  });
  // The runtime's own word, where nobody gave a reason.
  expect(
    doing({ kind: "cancelled", reason: "cancelled" }, cancelled).now,
  ).toBeUndefined();
  const pull = { number: 1, state: "merged" as const, base: "main" };
  expect(say({ status: "completed", finishedAt, pull })).toMatchObject({
    tone: "ok",
    state: "Completed",
    now: "Merged into main",
  });
  expect(say({ status: "completed", finishedAt }).now).toBeUndefined();
  expect(
    say({
      ...failed,
      resolved: { by: "human", note: "By another change", actor: undefined },
    }).now,
  ).toBe("Resolved: By another change");
  expect(say({ ...failed, finishedByHand: { at: before(60) } })).toMatchObject({
    state: "Finished by hand",
    time: "1m ago",
  });
});

test("a server that says nothing of the moment, or in a way this page does not know", () => {
  expect(Doing.parse({ kind: "tide", since: NOW })).toBeUndefined();
  expect(Doing.parse(undefined)).toBeUndefined();
  expect(say({ statusSince: before(540) })).toEqual({
    tone: "run",
    icon: "command",
    state: "Running",
    time: "9m",
    now: "Implement",
  });
  expect(say({ status: "waiting_retry", waiting: "the build" })).toMatchObject({
    state: "Waiting for next attempt",
    now: "the build",
  });
  expect(say({ status: "asleep" }).state).toBe("asleep");
});

test("a model without an everyday name is its id in the words, and is not given twice", () => {
  const { who } = doing({ ...AGENT, model: "a-model" });
  expect(who?.text).toMatch(/^Implementer · a-model/);
  expect(who).not.toHaveProperty("model");
});

test("OpenCode, whose mark is too high for the card, is named there; another agent has its mark", () => {
  const who = (adapter: string) =>
    doing({
      kind: "agent",
      since: "2026-01-15T10:00:00.000Z",
      worker: "implementer",
      adapter,
      model: "anthropic/claude-sonnet-5-6",
    }).who?.text;
  expect(who("opencode")).toMatch(/^Implementer · OpenCode · Sonnet 5\.6/);
  expect(who("claude-code")).toMatch(/^Implementer · Sonnet 5\.6/);
});
