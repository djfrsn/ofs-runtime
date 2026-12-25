/**
 * What a killed runner leaves on the machine (docs/stress.md): agents in the middle of a turn, each
 * with a child of its own as a real agent has, and a runner that ends without a word. The seed
 * decides how long after the last agent began the kill comes, and whether it takes the runner's
 * process group with it. For macOS and Linux: it needs `ps` and process groups. On Windows
 * `test/runtime/agent-children-windows.test.ts` holds the same for one agent.
 */
import { setTimeout as sleep } from "node:timers/promises";
import {
  commandLine,
  makeFactory,
  makeHome,
  queue,
  register,
} from "./lib/home.mjs";
import { readMarks } from "./lib/marks.mjs";
import {
  endAll,
  leftAfter,
  processText,
  startedUnder,
} from "./lib/processes.mjs";
import { between, oneOf } from "./lib/random.mjs";
import { limitOf, say, scenario } from "./lib/scenario.mjs";

const SIZES = { OFS_STRESS_SLOTS: 4, OFS_STRESS_KILLS: 2 };
/** How long the agents have to begin. */
const BEGIN_MS = 60_000;

/** The agents in a turn of a task's work: one that writes a title is not held, and ends by itself. */
const begun = (dir) =>
  readMarks(dir).filter(
    ({ what, edge }) => what === "agent" && edge === "begin",
  ).length;

await scenario("killed-agents", SIZES, async ({ dir, size, random }) => {
  const seconds = limitOf("seconds");
  const slots = size.OFS_STRESS_SLOTS;
  const home = makeHome(dir, { parallelRuns: slots });
  const ofs = await commandLine(home, dir);
  // The file is never written: every turn is open when the kill comes.
  await register(
    ofs,
    makeFactory(dir, { name: "held", ms: 0, hold: `${dir}/never` }),
  );
  const problems = [];
  for (let kill = 1; kill <= size.OFS_STRESS_KILLS; kill += 1) {
    for (let i = 0; i < slots; i += 1) await queue(ofs, "held", `task ${i}`);
    const runner = ofs.start("start");
    const until = Date.now() + BEGIN_MS;
    while (begun(dir) < kill * slots) {
      if (Date.now() > until)
        throw new Error(`the agents did not begin: ${runner.out()}`);
      await sleep(50);
    }
    const { pid } = runner.child;
    const running = () =>
      startedUnder(dir).filter((found) => found.pid !== pid);
    // An agent marks its beginning before it starts its child.
    while (running().length < 2 * slots && Date.now() < until) await sleep(50);
    await sleep(between(random, 0, 1000));
    const how = oneOf(random, ["alone", "with its group"]);
    const before = running();
    // Each agent has a child: fewer processes than that, and the kill would prove nothing.
    if (before.length < 2 * slots)
      throw new Error(`${before.length} processes of ${slots} agents ran`);
    process.kill(how === "alone" ? pid : -pid, "SIGKILL");
    await runner.ended;
    const left = await leftAfter(dir, seconds * 1000);
    say(
      `  kill ${kill}, ${how}: ${before.length} processes of ${slots} tasks before it, ${left.length} left ${seconds} s after`,
    );
    if (left.length > 0)
      problems.push(
        `${left.length} processes its agents had started still ran ${seconds} s after the runner was killed ${how}, such as ${processText(left[0])}`,
      );
    await endAll(left);
  }
  return problems;
});
