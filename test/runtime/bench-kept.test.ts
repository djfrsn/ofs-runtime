// @module-tag ordinary
/** The slots a factory keeps for benchmarks (docs/queue.md), while a run cannot use them yet. */
import { expect, it } from "vitest";
import {
  benchHome,
  looks,
  realTask,
  running,
  soon,
  startHeld,
} from "./bench-kit.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

it("slots a factory keeps for benchmarks go to no queued task while the run is still being read", async () => {
  const bench = await benchHome(temp, {
    places: 3,
    configurations: ["small"],
  });
  for (const [what, slots] of [
    ["total", "3"],
    ["benchmarks", "2"],
  ] as const) {
    const set = await bench.cli(["queue", "slots", what, slots]);
    expect(set.code, set.err).toBe(0);
  }
  for (let n = 0; n < 5; n += 1) await realTask(bench);
  const runner = startHeld(bench);
  await soon(() => expect(bench.turns).toHaveLength(3));
  const runId = await bench.queue();
  await soon(() => expect(runner.read).toEqual(["benched"]));
  bench.turns[0]?.end();
  bench.turns[0]?.end();
  await soon(() =>
    expect(runner.lines.join("\n").match(/waiting_gate/g)).toHaveLength(2),
  );
  await looks();
  // The other two tasks still wait: the slots that got free are the trials'.
  expect(bench.asked).toHaveLength(3);
  runner.release();
  await soon(() =>
    expect(running(bench, runId)).toEqual(["small/t01#1", "small/t01#2"]),
  );
  expect(bench.asked.filter((one) => one === "task/implement")).toHaveLength(3);
});
