/** The work of `ofs score last`; `src/cli/commands/score.ts` declares the command. */
import {
  findScorer,
  notWiredMeasureDeps,
  scoreTask,
  type EffectiveScorer,
  type MeasureDeps,
  type MeasureFactory,
  type ScoreResult,
} from "../../measure/index.js";
import { planLast, type LastPlan } from "../../measure/last.js";
import {
  costWords,
  scorerFacts,
  standingOf,
  talliesOf,
} from "../../measure/standing.js";
import { averageCost } from "../../numbers/measure.js";
import { storedTicket } from "../../runtime/records.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { taskName } from "../shared.js";
import { standingLines } from "./score-list.js";
import {
  printable,
  scoreLine,
  scoringOf,
  veilOf,
  withFactory,
  type ScoreListFlags,
} from "./score.js";

/** The arguments as they were typed. */
interface LastArguments {
  n: string;
  selector: string;
}

const counted = (n: number, what: string) =>
  `${n} ${what}${n === 1 ? "" : "s"}`;

/** What is going to happen, said before the first call. */
function planWords(plan: LastPlan, asked: number): string {
  const { tasks, unreadable } = plan;
  const calls = tasks.reduce((sum, task) => sum + task.calls, 0);
  const scored = tasks.filter((task) => task.calls === 0).length;
  const lines = [
    `${counted(calls, "judge call")} for ${counted(tasks.length, "finished task")}${calls === 0 ? "" : " (more when an answer has to be asked for again)"}`,
  ];
  if (scored > 0)
    lines.push(`  scored already and not judged again: ${scored}`);
  if (unreadable > 0)
    lines.push(
      `  passed over, because they changed nothing or it cannot be read any more: ${unreadable}`,
    );
  if (tasks.length < asked)
    lines.push(`  there are no more than ${tasks.length} to score`);
  return lines.join("\n");
}

interface Scored {
  taskId: string;
  result: ScoreResult;
}

/** Scores the tasks one after the other; `say` hears of each result as it is written down. */
async function judged(
  f: MeasureFactory,
  { slug }: EffectiveScorer,
  tasks: LastPlan["tasks"],
  say: (taskId: string, result: ScoreResult) => void,
): Promise<Scored[]> {
  const scored: Scored[] = [];
  if (tasks.length === 0) return scored;
  const driver = f.createDriver({ kind: "judge" });
  try {
    for (const { taskId } of tasks) {
      const scoring = { ...scoringOf(f, driver, taskId), scorer: slug };
      for (const result of await scoreTask(scoring)) {
        scored.push({ taskId, result });
        say(taskId, result);
      }
    }
  } finally {
    await driver.close();
  }
  return scored;
}

async function scoreLast(
  { io }: CliContext,
  f: MeasureFactory,
  scorer: EffectiveScorer,
  n: number,
  json: boolean,
): Promise<number> {
  const standing = () =>
    standingOf(f.store.paths, scorer, talliesOf(f.store).get(scorer.slug));
  const plan = await planLast(f, scorer, n);
  const { cost } = standing();
  const soFar =
    averageCost(cost) === null
      ? `What a call costs is not known yet: ${costWords(cost)}`
      : `So far: ${costWords(cost)}`;
  const say = json ? io.stderr : io.stdout;
  say(`${scorer.name}: ${planWords(plan, n)}\n${soFar}\n`);

  const todo = plan.tasks.filter(({ calls }) => calls > 0);
  const results = await judged(f, scorer, todo, (taskId, result) => {
    const name = taskName(taskId, storedTicket(f.store, taskId));
    if (!json) io.stdout(`${name}: ${scoreLine(result)}\n`);
  });
  const now = standing();
  const veil = veilOf(f.store, f.factory);
  io.stdout(
    json
      ? `${JSON.stringify(
          {
            ...scorerFacts(scorer, now),
            results: results.map(({ taskId, result }) => ({
              taskId,
              ...printable(result, veil),
            })),
          },
          null,
          2,
        )}\n`
      : `${standingLines(scorer, now)}\n`,
  );
  return results.some(({ result }) => result.status === "failed")
    ? EXIT.failed
    : EXIT.ok;
}

/** Scores the last `n` finished tasks whose change can be read, one after the other. */
export async function scoreLastAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  { n, selector }: LastArguments,
  opts: ScoreListFlags,
): Promise<void> {
  const { io, setExitCode } = context;
  if (!/^[1-9]\d{0,8}$/.test(n)) {
    io.stderr(
      `error: ofs score last takes how many tasks and then the scorer, e.g. ofs score last 10 quality; ${JSON.stringify(n)} is no number of tasks\n`,
    );
    setExitCode(EXIT.usage);
    return;
  }
  await withFactory(
    io,
    setExitCode,
    deps ?? notWiredMeasureDeps,
    opts.factory,
    async (f) => {
      const scorer = findScorer(f.factory, selector);
      setExitCode(
        await scoreLast(context, f, scorer, Number(n), opts.json === true),
      );
    },
  );
}
