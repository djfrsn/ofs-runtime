/**
 * Runs `work` with every interval it starts doing nothing.
 *
 * The clock of the fixture home moves one second each time it is read, so a run's times are the
 * number of reads. A run also renews its lease from an interval, every 20 s of real time, and a
 * renewal reads that clock: on a loaded machine a build that took longer got more reads, and with
 * them other durations than the tests expect. One process builds the fixture task by task, so
 * nothing in the build needs a renewal, a heartbeat or a look for a cancel. Timeouts stay real.
 */
import { vi } from "vitest";

export async function withQuietIntervals<T>(
  work: () => Promise<T>,
): Promise<T> {
  const start = globalThis.setInterval;
  const spy = vi
    .spyOn(globalThis, "setInterval")
    .mockImplementation((_run, ms) => start(() => undefined, ms));
  try {
    return await work();
  } finally {
    spy.mockRestore();
  }
}
