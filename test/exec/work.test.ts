/**
 * A command of a stage under the work pool (`runPooled`): its clock starts when its units are
 * held, not when it asked. The clock here is the test's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandResult } from "../../src/exec/commands.js";
import {
  runPooled,
  type WorkAsk,
  type WorkCost,
  type WorkGate,
} from "../../src/exec/work.js";

const ask: WorkAsk = {
  kind: "check",
  label: "check suite",
  key: "f check suite",
  weight: 2,
};

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** A pool that grants after `waitMs` of the clock, and keeps what it was given back. */
function gateAfter(waitMs: number, costs: (WorkCost | undefined)[]): WorkGate {
  return {
    async enter() {
      if (waitMs > 0) await pause(waitMs);
      return {
        units: 2,
        size: 4,
        waitedMs: waitMs,
        behind: waitMs === 0 ? [] : [{ label: "the suite", units: 4 }],
        done: (cost) => void costs.push(cost),
      };
    },
    waitedSince: () => 0,
    waits: async () => [],
  };
}

const result = (exitCode: number): CommandResult => ({
  exitCode,
  timedOut: false,
  output: "",
});

describe("a command under the work pool", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("starts its clock when the units are held: the wait is not the command's time", async () => {
    const asked = Date.now();
    const costs: (WorkCost | undefined)[] = [];
    const pooled = runPooled(
      { gate: gateAfter(5000, costs), ask, visit: 1, context: {} },
      async () => {
        await pause(1000);
        return result(0);
      },
      (ran) => ran,
    );
    await vi.advanceTimersByTimeAsync(6000);
    const { startedAt, events } = await pooled;
    expect(startedAt - asked).toBe(5000);
    expect(costs).toEqual([{ wallMs: 1000, exitCode: 0 }]);
    expect(events).toMatchObject([
      {
        type: "work.waited",
        payload: {
          kind: "check",
          name: "check suite",
          units: 2,
          waitedMs: 5000,
        },
      },
    ]);
  });

  it("writes no wait for a command whose units were free, or of weight 0", async () => {
    const costs: (WorkCost | undefined)[] = [];
    const free = await runPooled(
      { gate: gateAfter(0, costs), ask, visit: 1, context: {} },
      () => Promise.resolve(result(3)),
      (ran) => ran,
    );
    expect(free.events).toEqual([]);
    expect(costs).toEqual([{ wallMs: 0, exitCode: 3 }]);
    const light = await runPooled(
      {
        gate: gateAfter(5000, costs),
        ask: { ...ask, weight: 0 },
        visit: 1,
        context: {},
      },
      () => Promise.resolve(result(0)),
      (ran) => ran,
    );
    expect(light.events).toEqual([]);
    expect(costs).toHaveLength(1);
  });
});
