/**
 * What the runtime itself adds to a task (docs/stress.md): a task whose agents and commands take
 * no time, so what is left is the starting of processes, the git work and the log. The last line
 * is a number for `guarantees.yaml`: the median milliseconds from a task's first event to its last.
 */
import {
  commandLine,
  makeCheckout,
  makeFactory,
  makeHome,
  register,
} from "./lib/home.mjs";
import { say, scenario } from "./lib/scenario.mjs";
import { eventsOf, listTasks } from "./lib/tasks.mjs";
import { percentile } from "./lib/timing.mjs";

const SIZES = { OFS_STRESS_TASKS: 7 };
const NAME = "quick";

let median;
await scenario("task-time", SIZES, async ({ dir, size }) => {
  const home = makeHome(dir, { parallelRuns: 1 });
  const checkout = makeCheckout(dir);
  const ofs = await commandLine(home, dir);
  const factory = { name: NAME, repository: true, ms: 0 };
  await register(ofs, makeFactory(dir, factory), checkout);
  for (let i = 0; i < size.OFS_STRESS_TASKS; i += 1)
    await ofs.must("run", `task ${i}`, "--factory", NAME);
  const times = [];
  for (const { id, status } of await listTasks(ofs, [factory])) {
    if (status !== "completed") return [`${id} is ${status}, not completed`];
    const events = await eventsOf(ofs, id);
    times.push(Date.parse(events.at(-1).time) - Date.parse(events[0].time));
  }
  say(
    `  from the first event to the last: ${times.toSorted((a, b) => a - b).join(", ")} ms`,
  );
  median = percentile(times, 0.5);
  return [];
});
if (median !== undefined) say(String(median));
