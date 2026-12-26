/**
 * The times the driver's collector records on a turn's tool calls: when each was first reported,
 * when it reached a final status and when its permission request was answered (docs/harness.md).
 * The mock agent plays calls that take a while and calls that overlap. No test asserts that a
 * time is under a bound: a loaded machine is slow, and order and relations hold on it all the same.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callIntervals } from "../../src/exec/times-running.js";
import { isOpenCall, toolTime } from "../../src/exec/turn-times.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { TurnCollector } from "../../src/harness/turn.js";
import type { ToolCallRecord } from "../../src/model/types.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir) },
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
  });
  drivers.push(driver);
  return driver;
}

/** A recorded time in milliseconds; fails the test when the call has none. */
function ms(time: string | undefined): number {
  if (time === undefined) throw new Error("the call has no such time");
  return Date.parse(time);
}

/** The call whose command is `command`. */
function callOf(calls: ToolCallRecord[], command: string): ToolCallRecord {
  const call = calls.find((c) => c.command === command);
  if (call === undefined) throw new Error(`no tool call ${command}`);
  return call;
}

describe("the times of a turn's tool calls, with the mock agent", () => {
  it("records the start and the end of a call that takes a while, inside the turn", async () => {
    const driver = makeDriver();
    const before = Date.now();
    const result = await driver.runTurn(turn(work.dir, "@calls +a 30 -a"));
    const after = Date.now();
    const call = callOf(result.toolCalls, "a");
    expect(call.status).toBe("completed");
    expect(ms(call.startedAt)).toBeGreaterThanOrEqual(before);
    expect(ms(call.endedAt)).toBeGreaterThanOrEqual(ms(call.startedAt));
    expect(ms(call.endedAt)).toBeLessThanOrEqual(after);
    const time = toolTime(result.toolCalls);
    expect(time?.toolCallsTimed).toBe(1);
    expect(time?.toolMs).toBe(ms(call.endedAt) - ms(call.startedAt));
    expect(time?.toolMs).toBeLessThanOrEqual(after - before);
  });

  it("counts the time two overlapping calls cover once, not the sum of the two", async () => {
    const driver = makeDriver();
    const result = await driver.runTurn(
      turn(work.dir, "@calls +a 20 +b 20 -a 20 -b"),
    );
    const a = callOf(result.toolCalls, "a");
    const b = callOf(result.toolCalls, "b");
    // a starts, b starts, a ends, b ends: the two overlap between b's start and a's end.
    expect(ms(b.startedAt)).toBeGreaterThanOrEqual(ms(a.startedAt));
    expect(ms(a.endedAt)).toBeGreaterThanOrEqual(ms(b.startedAt));
    expect(ms(b.endedAt)).toBeGreaterThanOrEqual(ms(a.endedAt));
    const time = toolTime(result.toolCalls);
    expect(time?.toolCallsTimed).toBe(2);
    expect(time?.toolMs).toBe(ms(b.endedAt) - ms(a.startedAt));
    const sum =
      ms(a.endedAt) - ms(a.startedAt) + (ms(b.endedAt) - ms(b.startedAt));
    expect(time?.toolMs).toBeLessThanOrEqual(sum);
  });

  it("records when the permission request of a call was answered, between its start and its end", async () => {
    const driver = makeDriver();
    const result = await driver.runTurn(
      turn(work.dir, "@tool execute npm test"),
    );
    const call = callOf(result.toolCalls, "npm test");
    expect(call.permission).toBe("allowed");
    expect(ms(call.permissionAt)).toBeGreaterThanOrEqual(ms(call.startedAt));
    expect(ms(call.endedAt)).toBeGreaterThanOrEqual(ms(call.permissionAt));
  });

  it("ends a failed call, and leaves a call that never finished without an end", async () => {
    const driver = makeDriver();
    const result = await driver.runTurn(turn(work.dir, "@calls +a +b 5 !a"));
    const failed = callOf(result.toolCalls, "a");
    const open = callOf(result.toolCalls, "b");
    expect(failed.status).toBe("failed");
    expect(failed.endedAt).toBeDefined();
    expect(open.startedAt).toBeDefined();
    expect(open.endedAt).toBeUndefined();
    // The open call is in the count of the turn's calls and in no time.
    expect(toolTime(result.toolCalls)?.toolCallsTimed).toBe(1);
  });

  it("says a turn with no tool call spent no time in tools", async () => {
    const driver = makeDriver();
    const result = await driver.runTurn(turn(work.dir, "@echo"));
    expect(result.toolCalls).toEqual([]);
    expect(toolTime(result.toolCalls)).toEqual({
      toolMs: 0,
      toolCallsTimed: 0,
    });
  });
});

/** A collector whose clock the test moves, and that tells `onCalls` of the calls so far. */
function collector(onCalls?: (calls: readonly ToolCallRecord[]) => void) {
  const clock = { at: Date.parse("2026-01-01T00:00:00.000Z") };
  return {
    clock,
    turn: new TurnCollector("k", undefined, () => clock.at, onCalls),
  };
}

describe("TurnCollector with a clock of its own", () => {
  it("takes the first report as the start and the first final status as the end", () => {
    const { clock, turn: t } = collector();
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "c",
      title: "npm test",
      kind: "execute",
      status: "pending",
    });
    clock.at += 1000;
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      status: "in_progress",
    });
    clock.at += 4000;
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      status: "completed",
    });
    // A later update of a finished call (its output, say) moves nothing.
    clock.at += 9000;
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      status: "completed",
    });
    expect(t.result().toolCalls).toEqual([
      {
        kind: "execute",
        title: "npm test",
        command: "npm test",
        status: "completed",
        startedAt: "2026-01-01T00:00:00.000Z",
        begunAt: "2026-01-01T00:00:01.000Z",
        endedAt: "2026-01-01T00:00:05.000Z",
      },
    ]);
    // The second in which the agent still wrote the call is its own time, not the command's.
    expect(callIntervals(t.result().toolCalls)).toEqual([
      { start: clock.at - 13_000, end: clock.at - 9000 },
    ]);
  });

  it("takes the permission of a call that stays `pending` as its beginning", () => {
    const { clock, turn: t } = collector();
    const call = {
      toolCallId: "c",
      title: "npm test",
      kind: "execute",
    } as const;
    t.onUpdate({ sessionUpdate: "tool_call", ...call, status: "pending" });
    expect(callIntervals(t.result().toolCalls, clock.at)).toEqual([]);
    clock.at += 3000;
    const began = clock.at;
    t.recordPermission(call, { decision: "allowed", reason: "by the policy" });
    clock.at += 4000;
    // Its adapter says nothing more until it ends, and it runs all the same.
    const [open] = t.result().toolCalls;
    expect(open?.status).toBe("pending");
    expect(open?.begunAt).toBeUndefined();
    expect(callIntervals(t.result().toolCalls, clock.at)).toEqual([
      { start: began, end: clock.at },
    ]);
  });

  it("leaves a call reported as running at once with its first report as its beginning", () => {
    const { clock, turn: t } = collector();
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "c",
      title: "npm test",
      kind: "execute",
      status: "in_progress",
    });
    clock.at += 1000;
    expect(t.result().toolCalls[0]).not.toHaveProperty("begunAt");
    expect(callIntervals(t.result().toolCalls, clock.at)).toEqual([
      { start: clock.at - 1000, end: clock.at },
    ]);
  });

  it("tells a reader of the turn when a call is announced, when it begins and when it ends, and not of other updates", () => {
    const reports: ToolCallRecord[][] = [];
    const { clock, turn: t } = collector((calls) => reports.push([...calls]));
    const update = (status: "in_progress" | "completed") =>
      t.onUpdate({
        sessionUpdate: "tool_call_update",
        toolCallId: "c",
        status,
      });
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "c",
      title: "npm test",
      kind: "execute",
      status: "pending",
    });
    clock.at += 1000;
    update("in_progress"); // the call has begun: a reader counts it as running from here
    clock.at += 1000;
    update("in_progress"); // nothing new: nothing is reported
    clock.at += 3000;
    update("completed");
    clock.at += 1000;
    update("completed"); // a later update of a finished call changes nothing
    // Announced, begun, with the call still open, and the end.
    expect(reports.map((calls) => calls.map((c) => c.endedAt))).toEqual([
      [undefined],
      [undefined],
      ["2026-01-01T00:00:05.000Z"],
    ]);
    const begun = reports[1]?.[0];
    if (begun === undefined) throw new Error("the start was not published");
    expect(begun.status).toBe("in_progress");
    expect(isOpenCall(begun)).toBe(true);
    const first = reports[0]?.[0];
    if (first === undefined) throw new Error("no call was published");
    expect(first.startedAt).toBe("2026-01-01T00:00:00.000Z");
    // That first report says `pending`: the agent has begun nothing, so no reader of the running
    // turn counts the call as one that is running (`isOpenCall`).
    expect(first.status).toBe("pending");
    expect(isOpenCall(first)).toBe(false);
  });

  it("reports a call whose permission was asked before it was reported", () => {
    const reports: number[] = [];
    const { turn: t } = collector((calls) => reports.push(calls.length));
    t.recordPermission(
      { toolCallId: "p", title: "npm test", kind: "execute" },
      { decision: "allowed", reason: "allowed by the policy" },
    );
    expect(reports).toEqual([1]);
  });
});

describe("what the collector tells a reader of the running turn", () => {
  it("publishes a refused call with the refusal on it, so no reader reads it as running", () => {
    const reports: ToolCallRecord[][] = [];
    const { turn: t } = collector((calls) => reports.push([...calls]));
    t.recordPermission(
      {
        toolCallId: "p",
        title: "rm -rf /",
        kind: "execute",
        rawInput: { command: "rm -rf /" },
      },
      { decision: "denied", reason: "refused by the policy", rule: "policy:1" },
    );
    // The first thing a reader of the running turn is told of this call already says `denied`:
    // it is not an open call whose seconds are the tools' (`isOpenCall`).
    expect(reports).toHaveLength(1);
    const refused = reports[0]?.[0];
    if (refused === undefined) throw new Error("no call was published");
    expect(refused).toMatchObject({
      command: "rm -rf /",
      permission: "denied",
    });
    expect(refused.endedAt).toBeUndefined();
    expect(isOpenCall(refused)).toBe(false);
  });

  it("publishes a call again when an update brings the command the first report had not", () => {
    const reports: ToolCallRecord[][] = [];
    const { clock, turn: t } = collector((calls) => reports.push([...calls]));
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "c",
      title: "Bash",
      kind: "execute",
      status: "pending",
    });
    clock.at += 500;
    // The adapter reports the command itself only in an update: without a second report the
    // running turn would show no command at all until the call ended.
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      status: "in_progress",
      rawInput: { command: "npm run check" },
    });
    expect(reports.map((calls) => calls[0]?.command)).toEqual([
      "Bash",
      "npm run check",
    ]);
  });

  it("replaces a title that stood in for a command with a later one, until the call states its own", () => {
    const { clock, turn: t } = collector();
    const report = (title: string, status: "pending" | "in_progress") =>
      t.onUpdate({
        sessionUpdate: title === "Bash" ? "tool_call" : "tool_call_update",
        toolCallId: "c",
        title,
        kind: "execute",
        status,
      });
    // Nothing but the tool's name at first; the command arrives in the title of a later update.
    report("Bash", "pending");
    expect(t.result().toolCalls[0]?.command).toBe("Bash");
    clock.at += 100;
    report("npm run check", "in_progress");
    expect(t.result().toolCalls[0]?.command).toBe("npm run check");
    // Once the call states its command, no title replaces it again.
    clock.at += 100;
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      status: "in_progress",
      rawInput: { command: "npm run check --silent" },
    });
    clock.at += 100;
    report("Bash", "in_progress");
    expect(t.result().toolCalls[0]?.command).toBe("npm run check --silent");
  });

  it("never puts the tool's name in place of the command the call stated", () => {
    const reports: ToolCallRecord[][] = [];
    const { clock, turn: t } = collector((calls) => reports.push([...calls]));
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "c",
      title: "Bash",
      kind: "execute",
      status: "pending",
      rawInput: { command: "npx vitest run test" },
    });
    clock.at += 500;
    // An update of the running call that carries no `rawInput`: its title must not replace the
    // command a reader of the turn is watching.
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "c",
      title: "Bash",
      kind: "execute",
      status: "in_progress",
    });
    expect(t.result().toolCalls[0]?.command).toBe("npx vitest run test");
    // The running turn was told twice: of the call, and that it began. The command never changed.
    expect(reports.map((calls) => calls[0]?.command)).toEqual([
      "npx vitest run test",
      "npx vitest run test",
    ]);
  });

  it("starts a call at its permission request when no tool_call came first", () => {
    const { clock, turn: t } = collector();
    clock.at += 250;
    t.recordPermission(
      { toolCallId: "p", title: "edit a.txt", kind: "edit" },
      { decision: "denied", reason: "refused by the policy", rule: "policy:1" },
    );
    expect(t.result().toolCalls).toEqual([
      {
        kind: "edit",
        title: "edit a.txt",
        permission: "denied",
        permissionReason: "refused by the policy",
        permissionRule: "policy:1",
        startedAt: "2026-01-01T00:00:00.250Z",
        permissionAt: "2026-01-01T00:00:00.250Z",
      },
    ]);
  });
});
