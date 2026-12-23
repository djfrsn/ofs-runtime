import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchTurn, type Activity } from "../../src/harness/turn-watch.js";

/** Whether the watch has cut the turn by now. */
async function cutBy(
  watch: ReturnType<typeof watchTurn>,
): Promise<string | undefined> {
  let limit: string | undefined;
  void watch.cut.then((cut) => (limit = cut.limit));
  await vi.advanceTimersByTimeAsync(0);
  return limit;
}

describe("a turn's limits and the time its commands waited for the work pool", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("cuts a silent turn at the stall limit when nothing waited", async () => {
    const activity: Activity = { at: Date.now() };
    const watch = watchTurn({ stallMs: 1000 }, activity);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await cutBy(watch)).toBe("stall");
    watch.stop();
  });

  it("does not count the time waited as silence", async () => {
    const activity: Activity = { at: Date.now() };
    const started = Date.now();
    // The task's command waits in the pool for the first 1500 ms of the turn.
    const paused = (since: number): number =>
      Math.max(
        0,
        Math.min(Date.now(), started + 1500) - Math.max(since, started),
      );
    const watch = watchTurn({ stallMs: 1000, paused }, activity);
    await vi.advanceTimersByTimeAsync(2400);
    expect(await cutBy(watch)).toBe(undefined);
    await vi.advanceTimersByTimeAsync(200);
    expect(await cutBy(watch)).toBe("stall");
    watch.stop();
  });

  it("puts the wall limit off by the time waited, once", async () => {
    const activity: Activity = { at: Date.now() };
    const watch = watchTurn(
      { stallMs: 60_000, maxMs: 1000, paused: () => 300 },
      activity,
    );
    await vi.advanceTimersByTimeAsync(1200);
    expect(await cutBy(watch)).toBe(undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(await cutBy(watch)).toBe("max");
    watch.stop();
  });
});
