/** The clock of the fixture home is not read by a timer, however long the build takes. */
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vitest";
import { withQuietIntervals } from "./quiet-intervals.js";

/** How often an interval of 1 ms ran in 50 ms. */
async function ticks(): Promise<number> {
  let count = 0;
  const timer = setInterval(() => (count += 1), 1);
  await sleep(50);
  clearInterval(timer);
  return count;
}

it("an interval started inside does nothing, and one started after it runs again", async () => {
  expect(await withQuietIntervals(ticks)).toBe(0);
  expect(await ticks()).toBeGreaterThan(0);
});

it("intervals run again after work that failed", async () => {
  await expect(
    withQuietIntervals(() => Promise.reject(new Error("no fixture"))),
  ).rejects.toThrow("no fixture");
  expect(await ticks()).toBeGreaterThan(0);
});
