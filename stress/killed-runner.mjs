/**
 * The runner is killed again and again while it works, and started again at once
 * (docs/stress.md). The seed decides when each kill comes and whether it takes the runner alone or
 * the runner with everything in its process group (a git command in the middle of its work).
 */
import { setTimeout as sleep } from "node:timers/promises";
import {
  commandLine,
  makeCheckout,
  makeFactory,
  makeHome,
  queue,
  register,
} from "./lib/home.mjs";
import { takeovers, titleAgainProblems } from "./lib/judge.mjs";
import { readMarks, spansOf } from "./lib/marks.mjs";
import { isOwn, leftAfter, processText } from "./lib/processes.mjs";
import { between, oneOf } from "./lib/random.mjs";
import { say, scenario } from "./lib/scenario.mjs";
import {
  eventsOf,
  hasEnded,
  listTasks,
  taskProblems,
  verifyProblems,
} from "./lib/tasks.mjs";

const SIZES = {
  OFS_STRESS_TASKS: 60,
  OFS_STRESS_SLOTS: 6,
  OFS_STRESS_KILLS: 12,
  /** The longest a runner lives before it is killed. */
  OFS_STRESS_KILL_MS: 5000,
};
/**
 * How long the tasks have to end after the last kill. A task of a killed runner waits for its
 * lease, 60 s, and one whose run stopped with an error for another 60 s (docs/execution.md).
 */
const SETTLE_MS = 160_000;
/** A command cut off with its runner is not run again by itself where the factory does not say so. */
const CUT_COMMAND = /may have had effects/;

/** Kills the runner at the times of the seed. Returns what the runners printed. */
async function killAgain(ofs, { kills, longest, random }) {
  const printed = [];
  for (let kill = 1; kill <= kills; kill += 1) {
    const runner = ofs.start("start");
    const after = between(random, 300, longest);
    const how = oneOf(random, ["alone", "with its group"]);
    await sleep(after);
    process.kill(
      how === "alone" ? runner.child.pid : -runner.child.pid,
      "SIGKILL",
    );
    const ended = await runner.ended;
    if (ended !== "SIGKILL")
      throw new Error(`the runner had ended with ${ended}: ${runner.out()}`);
    printed.push(runner.out());
    say(`  kill ${kill}: ${how}, after ${after} ms`);
  }
  return printed;
}

/**
 * Runs the tasks to their end. A task that failed because its command was cut off is retried, as
 * a person does; a task that fails for another reason stays failed, and is a problem.
 */
async function settle(ofs, factories) {
  const runner = ofs.start("start");
  const until = Date.now() + SETTLE_MS;
  let retried = 0;
  let open;
  for (;;) {
    open = 0;
    for (const task of await listTasks(ofs, factories)) {
      if (!hasEnded(task)) open += 1;
      if (task.status !== "failed") continue;
      const events = await eventsOf(ofs, task.id);
      const failed = events.findLast(({ type }) => type === "task.failed");
      if (!CUT_COMMAND.test(failed.payload.reason)) continue;
      await ofs.must("retry", task.id);
      retried += 1;
      open += 1;
    }
    if (open === 0 || Date.now() > until) break;
    await sleep(500);
  }
  await ofs.must("stop", "--now");
  await runner.ended;
  return { retried, printed: runner.out() };
}

await scenario("killed-runner", SIZES, async ({ dir, size, random }) => {
  const home = makeHome(dir, { parallelRuns: size.OFS_STRESS_SLOTS });
  const checkout = makeCheckout(dir);
  const ofs = await commandLine(home, dir);
  const factories = [
    { name: "plain", ms: 300 },
    { name: "git", repository: true, rerun: true, ms: 300 },
    { name: "git-once", repository: true, ms: 300 },
  ];
  for (const factory of factories)
    await register(
      ofs,
      makeFactory(dir, factory),
      factory.repository ? checkout : undefined,
    );
  for (let i = 0; i < size.OFS_STRESS_TASKS; i += 1)
    await queue(ofs, factories[i % factories.length].name, `task ${i}`);

  const printed = await killAgain(ofs, {
    kills: size.OFS_STRESS_KILLS,
    longest: size.OFS_STRESS_KILL_MS,
    random,
  });
  const lastKill = Date.now();
  const settled = await settle(ofs, factories);
  printed.push(settled.printed);
  // What a dead runner's agents leave is the promise of killed-agents.mjs.
  const left = (await leftAfter(dir, 5000)).filter(isOwn(dir));

  const problems = [];
  const spans = spansOf(readMarks(dir));
  const listed = await listTasks(ofs, factories);
  let crashes = 0;
  for (const task of listed) {
    const events = await eventsOf(ofs, task.id);
    crashes += takeovers(events);
    const found = [
      ...taskProblems({ home, checkout }, task, events, spans),
      ...titleAgainProblems(task.id, spans),
    ];
    const said = printed
      .join("")
      .split("\n")
      .filter((line) => line.includes(task.id) && line.includes("error"));
    problems.push(
      ...found.map((problem) =>
        said.length === 0
          ? problem
          : `${problem}; the runner said: ${said.at(-1)}`,
      ),
    );
  }
  say(
    `  ${listed.length} tasks, ${size.OFS_STRESS_KILLS} kills, ${crashes} runs taken over, ${settled.retried} retried; all ended ${((Date.now() - lastKill) / 1000).toFixed(0)} s after the last kill`,
  );
  // Kills that met no work would prove nothing.
  if (crashes === 0) throw new Error("no kill met a task that ran");
  if (listed.length !== size.OFS_STRESS_TASKS)
    problems.push(
      `${listed.length} tasks are listed, and ${size.OFS_STRESS_TASKS} were made`,
    );
  problems.push(
    ...(await verifyProblems(ofs, factories)),
    ...left.map((found) => `a process is left: ${processText(found)}`),
  );
  return problems;
});
