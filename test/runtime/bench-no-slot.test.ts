// @module-tag ordinary
/** A queued benchmark run whose factory has no slot, because others have all as their own (docs/queue.md). */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { benchHome, looks, running, soon } from "./bench-kit.js";
import { passChecks, writeSuite } from "./bench-suite-kit.js";
import { useTemp, writeFactory } from "./helpers.js";

const temp = useTemp();

describe("a run whose factory has no slot left", () => {
  it("holds back no run of another factory, says why it waits, and starts once it has a slot", async () => {
    const bench = await benchHome(temp, {
      places: 2,
      configurations: ["small"],
    });
    const other = writeFactory(join(bench.repo, "other"), {
      name: "other",
      repositories: [],
    });
    writeSuite(other, { configurations: ["large"] });
    bench.commit("another factory");
    const { factory: second } = await registerFactory(other, {
      env: bench.env,
    });
    await passChecks(second, bench.env);
    const total = async (count: string) => {
      const args = ["queue", "slots", "total", count, "--factory", "other"];
      const { code, err } = await bench.cli(args);
      expect(code, err).toBe(0);
    };
    await total("2");
    const first = await bench.queue();
    await bench.queue("--factory", "other");
    const runner = bench.start();
    await soon(() => expect(bench.asked).toEqual(["large/t01", "large/t01"]));
    await soon(() => expect(bench.state(first).waiting).toBeDefined());
    expect((await bench.cli(["bench", "show", first])).out).toContain(
      "waits: no slot is left for it: other factories have all of limits.parallelRuns as numbers of their own",
    );
    // Said once, however often the runner looks.
    await looks();
    expect(
      runner.lines.filter((line) => line.includes("no slot is left for it")),
    ).toHaveLength(1);

    await total("1");
    bench.turns[0]?.end();
    await soon(() => expect(running(bench, first)).toEqual(["small/t01#1"]));
    expect(bench.state(first).waiting).toBeUndefined();
    await runner.stop();
  });

  it("does not keep a runner that drains from ending", async () => {
    const bench = await benchHome(temp, { places: 1 });
    const other = writeFactory(join(bench.repo, "other"), {
      name: "other",
      repositories: [],
    });
    await registerFactory(other, { env: bench.env });
    await bench.cli(["queue", "slots", "total", "1", "--factory", "other"]);
    // One that goes first asks at another place of the look.
    const runId = await bench.queue("--now");
    await bench.start({ drain: true }).ended;
    expect(bench.asked).toEqual([]);
    expect(bench.state(runId).waiting?.reason).toContain("no slot is left");
  });
});
