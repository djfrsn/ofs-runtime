/**
 * Many tasks in several factories on one home, run by several processes that compete for the
 * machine's run slots: one `ofs start`, and beside it `ofs run` processes that each run a task of
 * their own (docs/stress.md).
 */
import {
  commandLine,
  makeCheckout,
  makeFactory,
  makeHome,
  queue,
  register,
} from "./lib/home.mjs";
import {
  askedProblems,
  mostAtOnce,
  runsOf,
  taskSpans,
  titleLimitProblems,
  workSpans,
} from "./lib/judge.mjs";
import { readMarks, spansOf } from "./lib/marks.mjs";
import { leftAfter, processText } from "./lib/processes.mjs";
import { between, oneOf } from "./lib/random.mjs";
import { say, scenario } from "./lib/scenario.mjs";
import {
  eventsOf,
  listTasks,
  promptsByTask,
  taskProblems,
  verifyProblems,
} from "./lib/tasks.mjs";

const SIZES = {
  /** Tasks queued for `ofs start`. */
  OFS_STRESS_TASKS: 60,
  /** Tasks beside them, each run by an `ofs run` process of its own. */
  OFS_STRESS_OWN_RUNS: 12,
  OFS_STRESS_SLOTS: 6,
};
/** The turns of a task of `makeFactory`: of `implement` and of `review`. */
const TURNS = 2;
/** The share of the third factory, below the machine's limit. */
const SHARE = 2;

/** The most tasks that ran at once, by the log and by the witness, against the limit. */
function limitProblems(what, tasks, limit) {
  const problems = [];
  const logged = mostAtOnce(tasks.flatMap(({ events }) => runsOf(events)));
  const seen = mostAtOnce(
    taskSpans(workSpans(tasks.flatMap(({ spans }) => spans))),
  );
  say(
    `  ${what}: at most ${logged.most} at once by the log and ${seen.most} by the witness, limit ${limit}`,
  );
  for (const [by, { most, at }] of [
    ["the log", logged],
    ["the witness", seen],
  ])
    if (most > limit)
      problems.push(
        `${most} tasks of ${what} ran at once by ${by}, over the limit of ${limit} (at ${new Date(at).toISOString()})`,
      );
  return problems;
}

await scenario("many-tasks", SIZES, async ({ dir, size, random }) => {
  const slots = size.OFS_STRESS_SLOTS;
  const home = makeHome(dir, {
    parallelRuns: slots,
    factories: { shared: SHARE },
  });
  const checkout = makeCheckout(dir);
  const ofs = await commandLine(home, dir);
  const factories = [
    { name: "plain", ms: 100 },
    { name: "git", repository: true, ms: 100 },
    { name: "shared", ms: 100 },
  ];
  for (const factory of factories)
    await register(
      ofs,
      makeFactory(dir, factory),
      factory.repository ? checkout : undefined,
    );
  for (let i = 0; i < size.OFS_STRESS_TASKS; i += 1)
    await queue(ofs, factories[i % factories.length].name, `task ${i}`);

  const began = Date.now();
  const started = [ofs.start("start", "--drain")];
  for (let i = 0; i < size.OFS_STRESS_OWN_RUNS; i += 1) {
    const { name } = oneOf(random, factories);
    started.push(ofs.start("run", `own task ${i}`, "--factory", name));
    // Some come together and some apart.
    await new Promise((resolve) => {
      setTimeout(resolve, between(random, 0, 1) * between(random, 0, 400));
    });
  }
  const problems = [];
  for (const { ended, out } of started) {
    const code = await ended;
    if (code !== 0)
      problems.push(`an ofs process ended with ${code}: ${out()}`);
  }
  const left = await leftAfter(dir, 5000);

  const listed = await listTasks(ofs, factories);
  const spans = spansOf(readMarks(dir));
  const prompts = promptsByTask(dir);
  const tasks = [];
  for (const task of listed) {
    const events = await eventsOf(ofs, task.id);
    const own = spans.filter((span) => span.task === task.id);
    tasks.push({ task, events, spans: own });
    problems.push(...taskProblems({ home, checkout }, task, events, own));
    const runs = runsOf(events).length;
    if (runs !== 1) problems.push(`${task.id} was run ${runs} times, not once`);
    problems.push(...askedProblems(task.id, prompts.get(task.id), own, TURNS));
  }
  const wanted = size.OFS_STRESS_TASKS + size.OFS_STRESS_OWN_RUNS;
  if (listed.length !== wanted)
    problems.push(`${listed.length} tasks are listed, and ${wanted} were made`);
  say(
    `  ${listed.length} tasks in ${((Date.now() - began) / 1000).toFixed(1)} s, by ${started.length} processes`,
  );
  problems.push(
    ...limitProblems("the machine", tasks, slots),
    ...limitProblems(
      "the factory with a share",
      tasks.filter(({ task }) => task.factory.name === "shared"),
      Math.min(SHARE, slots),
    ),
    ...titleLimitProblems(spans),
    ...(await verifyProblems(ofs, factories)),
    ...left.map((found) => `a process is left: ${processText(found)}`),
  );
  return problems;
});
