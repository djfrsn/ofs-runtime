/**
 * Which tasks a comparison takes (docs/measure.md, "Checking a task"): the ones that passed all five
 * checks. The others are left out by name, with the check they lack.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { shortId } from "../../src/exec/ids.js";
import { loadSuite } from "../../src/measure/suite.js";
import { withVersion } from "../../src/measure/task-version.js";
import { openBenchStore } from "../../src/measure/paths.js";
import { validateFactory } from "../../src/load/index.js";
import { benchHome } from "./bench-kit.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();
type Bench = Awaited<ReturnType<typeof benchHome>>;

/** A model has compared the task's request with its exam again, and found this. */
async function findGap({ factory, entry, env }: Bench, slug: string) {
  const { effective } = await validateFactory(factory);
  if (effective === undefined) throw new Error("the factory is not valid");
  const task = loadSuite(effective, "core").tasks.find((t) => t.slug === slug);
  if (task === undefined) throw new Error(`no task ${slug}`);
  const { version } = withVersion("core", task, []);
  const store = openBenchStore({ name: entry.name, root: entry.path }, { env });
  const runId = shortId("c");
  store.append(
    runId,
    [
      newEvent("bench.task.read", {
        suite: "core",
        task: slug,
        version,
        examAsks: ["the exam asks for a message the request does not give"],
        requestAsks: [],
        adapter: "test",
        model: "reader",
      }),
    ],
    { runId },
  );
  store.close();
}

it("AC6: a comparison leaves out the task with a gap nobody has decided on, and says why", async () => {
  const bench = await benchHome(temp, { tasks: 21 });
  await findGap(bench, "t07");
  const reason =
    "t07: request: reader found 1 thing the exam asks for and the request does not say, and 0 the other way round, and no person has decided on it";
  const asked = await bench.cli(["bench", "core"]);
  expect(asked.code, asked.err).toBe(0);
  expect(asked.out + asked.err).toContain(reason);
  const runId = /b-[a-z0-9]{6}/.exec(asked.out)?.[0] ?? "";
  const { plan, trials } = bench.state(runId);
  expect(plan.tasks).toHaveLength(20);
  expect(plan.tasks).not.toContain("t07");
  expect(plan.leftOut?.map(({ task }) => task)).toEqual(["t07"]);
  expect(trials.some(({ task }) => task === "t07")).toBe(false);

  bench.auto.on = true;
  await bench.start({ drain: true }).ended;
  const report = await bench.cli(["bench", "report", runId]);
  expect(report.out).toContain(`- ${reason}`);
});

it("a comparison with fewer than 20 tasks that passed is refused, with every reason; a try-out takes them all", async () => {
  const bench = await benchHome(temp);
  const file = join(bench.factory, "benchmarks/core/tasks/t03.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace("Do t03", "Make t03"));
  bench.commit("another request");
  const refused = await bench.cli(["bench", "core"]);
  expect(refused.code).not.toBe(0);
  expect(refused.err).toContain("and 19 of these 20 did");
  expect(refused.err).toContain("t03: names: not looked for yet");

  const { plan } = bench.state(
    await bench.queue("--configuration", "small", "--trials", "1"),
  );
  expect(plan.kind).toBe("try-out");
  expect(plan.tasks).toHaveLength(20);
  expect(plan.leftOut).toBeUndefined();
});

it("the try-out counts only when its configuration is not one of those compared", async () => {
  const bench = await benchHome(temp, {
    configurations: ["small", "large", "probe"],
  });
  const refused = await bench.cli(["bench", "core"]);
  expect(refused.code).not.toBe(0);
  expect(refused.err).toContain(
    "try-out: only by probe, which this run compares",
  );
  const taken = await bench.cli([
    "bench",
    "core",
    "--configuration",
    "small",
    "--configuration",
    "large",
  ]);
  expect(taken.code, taken.err).toBe(0);
});
