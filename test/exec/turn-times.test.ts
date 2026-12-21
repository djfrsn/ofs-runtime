/**
 * The tool time of a turn (`src/exec/turn-times.ts`) on times written by hand, and what the
 * executor writes from it: `turn.completed` with the turn's own duration and its tool time,
 * `permission.decided` with the time of the decision, and the calls' times in the stored turn.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { EventOf } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import {
  coveredMs,
  intervalOf,
  mergeIntervals,
  toolTime,
} from "../../src/exec/turn-times.js";
import type { ToolCallRecord } from "../../src/model/types.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** A time `seconds` after a fixed start, as the collector writes it. */
const at = (seconds: number) =>
  new Date(
    Date.parse("2026-03-01T10:00:00.000Z") + seconds * 1000,
  ).toISOString();

function call(
  command: string,
  start?: number,
  end?: number,
  extra: Partial<ToolCallRecord> = {},
): ToolCallRecord {
  const record: ToolCallRecord = { kind: "execute", title: command, command };
  if (start !== undefined) record.startedAt = at(start);
  if (end !== undefined) record.endedAt = at(end);
  return { ...record, ...extra };
}

describe("toolTime", () => {
  it("adds calls that do not overlap", () => {
    expect(toolTime([call("a", 0, 2), call("b", 5, 6)])).toEqual({
      toolMs: 3000,
      toolCallsTimed: 2,
    });
  });

  it("counts overlapping and nested calls once", () => {
    // a 0..10, b 4..12 (overlaps a), c 5..6 (inside both), d 20..21 (apart).
    const calls = [
      call("a", 0, 10),
      call("b", 4, 12),
      call("c", 5, 6),
      call("d", 20, 21),
    ];
    expect(toolTime(calls)).toEqual({ toolMs: 13_000, toolCallsTimed: 4 });
  });

  it("is zero for a turn with no tool call", () => {
    expect(toolTime([])).toEqual({ toolMs: 0, toolCallsTimed: 0 });
  });

  it("is not known when no call carries a time, as in a turn stored before times were recorded", () => {
    expect(toolTime([call("npm test"), call("git status")])).toBeUndefined();
  });

  it("leaves a call that never finished out of the time and out of the timed count", () => {
    expect(toolTime([call("a", 0, 3), call("hangs", 1)])).toEqual({
      toolMs: 3000,
      toolCallsTimed: 1,
    });
  });

  it("leaves out a call the permission policy refused, however its adapter closed it", () => {
    // The policy said no and the agent's adapter closed the call as failed a minute later: the
    // log must not say the tools took that minute, which the report gives to nobody.
    const refused = call("rm -rf /", 0, 60, {
      status: "failed",
      permission: "denied",
      permissionAt: at(0),
    });
    expect(toolTime([call("npm test", 0, 3), refused])).toEqual({
      toolMs: 3000,
      toolCallsTimed: 1,
    });
    // One left open by its adapter was never in the time either.
    const open = call("rm -rf /", 0, undefined, { permission: "denied" });
    expect(toolTime([call("npm test", 0, 3), open])).toEqual({
      toolMs: 3000,
      toolCallsTimed: 1,
    });
  });

  it("leaves out a call whose times cannot be read or run backwards", () => {
    const calls = [
      call("a", 0, 1),
      call("backwards", 9, 8),
      call("unreadable", 0, 1, { endedAt: "yesterday" }),
    ];
    expect(toolTime(calls)).toEqual({ toolMs: 1000, toolCallsTimed: 1 });
  });
});

describe("intervals", () => {
  it("merges intervals that touch and keeps apart those that do not", () => {
    expect(
      mergeIntervals([
        { start: 5, end: 7 },
        { start: 0, end: 2 },
        { start: 2, end: 3 },
      ]),
    ).toEqual([
      { start: 0, end: 3 },
      { start: 5, end: 7 },
    ]);
    expect(coveredMs([])).toBe(0);
  });

  it("reads no interval from a missing time", () => {
    expect(intervalOf(undefined, at(1))).toBeUndefined();
    expect(intervalOf(at(1), undefined)).toBeUndefined();
    expect(intervalOf(at(1), at(1))).toEqual({
      start: Date.parse(at(1)),
      end: Date.parse(at(1)),
    });
  });
});

/** One stage, whose turn reports `toolCalls` and asks for `asks`. */
async function runOneStage(
  name: string,
  toolCalls: ToolCallRecord[],
  asks: { kind: string; command: string }[] = [],
) {
  const factory = makeFactory({
    name,
    root: join(ctx.home, "checkouts", name),
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: { work: { worker: "builder", to: "end" } },
    },
  });
  const store = Store.open(factory);
  const driver = new FakeAgent(
    scriptTable([
      { kind: "stage", reply: reply.done({ ok: true }, { toolCalls, asks }) },
    ]),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver });
  const task = executor.createTask("Do the work.");
  const outcome = await executor.run(task.id);
  expect(outcome.status).toBe("completed");
  const events = store.events(task.id);
  const completed = events.filter(
    (e): e is EventOf<"turn.completed"> => e.type === "turn.completed",
  );
  const decided = events.filter(
    (e): e is EventOf<"permission.decided"> => e.type === "permission.decided",
  );
  const turns = store.turns(task.id);
  store.close();
  return { completed, decided, turns };
}

describe("what the executor writes about a turn's times", () => {
  it("puts the turn's duration and its tool time into turn.completed, and keeps the calls' times with the turn", async () => {
    const calls = [call("npm run check", 0, 40), call("git status", 30, 45)];
    const { completed, turns } = await runOneStage("timed", calls);
    expect(completed).toHaveLength(1);
    const payload = completed[0]?.payload;
    expect(payload?.toolCalls).toBe(2);
    expect(payload?.toolCallsTimed).toBe(2);
    expect(payload?.toolMs).toBe(45_000);
    expect(payload?.durationMs).toBeGreaterThanOrEqual(0);
    expect(turns[0]?.toolCalls).toEqual(calls);
  });

  it("says zero tool time for a turn with no tool call, and nothing for calls without times", async () => {
    const none = await runOneStage("none", []);
    expect(none.completed[0]?.payload).toMatchObject({
      toolCalls: 0,
      toolMs: 0,
      toolCallsTimed: 0,
    });
    const untimed = await runOneStage("untimed", [call("npm test")]);
    const payload = untimed.completed[0]?.payload;
    expect(payload?.toolCalls).toBe(1);
    expect(payload).not.toHaveProperty("toolMs");
    expect(payload).not.toHaveProperty("toolCallsTimed");
    expect(payload?.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("carries the time of a permission decision in permission.decided, apart from the event's own time", async () => {
    const decidedCall = call("npm test", 3, 9, {
      permission: "allowed",
      permissionAt: at(4),
    });
    const timed = await runOneStage("decided", [decidedCall]);
    expect(timed.decided.map((e) => e.payload)).toEqual([
      {
        tool: "npm test",
        toolKind: "execute",
        command: "npm test",
        decision: "allowed",
        decidedAt: at(4),
      },
    ]);
    // The event's own time is when it was appended, long after the decision of this script.
    expect(timed.decided[0]?.time).not.toBe(at(4));

    // A decision without a recorded time (the scripted agent's own asks) is written as before.
    const asked = await runOneStage(
      "asked",
      [],
      [{ kind: "execute", command: "npm test" }],
    );
    expect(asked.decided).toHaveLength(1);
    expect(asked.decided[0]?.payload).not.toHaveProperty("decidedAt");
  });
});
