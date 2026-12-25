/**
 * What follows from a benchmark run (docs/measure.md, "The verdict"): the scores of each
 * configuration with how sure they are, which one is best, which is most efficient and which costs
 * least, or that the run cannot tell. Rules over the numbers of the report and nothing else: no
 * model writes a word of it, and the same report gives the same verdict.
 */
import { deriveFamily } from "../review/roles.js";
import { independence } from "../review/select.js";
import { LEAST_TASKS, LEAST_TRIALS } from "./comparison.js";
import type { BenchReport } from "./report.js";
import {
  measuredRun,
  restSentence,
  totalOf,
  type Measured,
  type MeasuredRun,
} from "./verdict-cells.js";
import {
  drawTasks,
  meansOf,
  rangeOf,
  tidy,
  type Draws,
  type TaskSum,
} from "./verdict-draws.js";
import { recommend, summaryOf, type Rated } from "./verdict-recommend.js";
import type {
  BenchVerdict,
  JudgeCloseness,
  VerdictConfiguration,
  VerdictCost,
  VerdictScore,
  VerdictTask,
} from "./verdict-types.js";
import {
  counted,
  listed,
  moneyText,
  percentRange,
  scoreRange,
  timeText,
} from "./verdict-words.js";

type Quality = NonNullable<BenchReport["quality"]>;

const passes = ({ tasks }: Measured): TaskSum[] => tasks.map((t) => t.passed);
const grades = ({ tasks }: Measured): TaskSum[] => tasks.map((t) => t.grades);
/** In how many tasks a trial of the configuration counts. */
const tasksIn = (one: Measured): number =>
  passes(one).filter(({ of }) => of > 0).length;

/** Whether the run is large enough for a range: fewer tasks or trials look surer than they are. */
const isLarge = (report: BenchReport, one: Measured): boolean =>
  report.trialsPerTask >= LEAST_TRIALS && tasksIn(one) >= LEAST_TASKS;

/**
 * What a trial cost on average, with the attempts that were cut before it: they were paid for too,
 * and one whose cost nobody knows makes the whole a lower bound.
 */
function costOf({ ran, earlier }: Measured): VerdictCost {
  if (ran.length === 0)
    return { usd: null, known: false, text: "Not known", note: "No trial ran" };
  const reported = ran.filter(
    ({ usage, costUnknown }) =>
      usage.costUsd !== undefined && costUnknown !== true,
  );
  // One that reported a part of its cost before it was lost cost at least that.
  const usd = tidy(
    [...ran, ...earlier].reduce(
      (sum, { usage }) => sum + (usage.costUsd ?? 0),
      0,
    ) / ran.length,
  );
  const lost = earlier.filter(
    ({ usage, costUnknown }) =>
      usage.costUsd === undefined || costUnknown === true,
  ).length;
  if (reported.length === ran.length && lost === 0)
    return { usd, known: true, text: moneyText(usd), note: "A trial" };
  return {
    usd,
    known: false,
    text: usd === 0 ? "Not known" : `≥ ${moneyText(usd)}`,
    note:
      reported.length === ran.length
        ? `Not known for ${counted(lost, "earlier attempt")}`
        : `Known for ${reported.length} of ${counted(ran.length, "trial")}`,
  };
}

const CLOSENESS = {
  "same-model-new-session": "Same model",
  "different-model": "Same company",
  "different-family": "Other company",
} as const satisfies Record<ReturnType<typeof independence>, JudgeCloseness>;

const withFamily = (of: { adapter: string; model: string }) => ({
  ...of,
  family: deriveFamily(of.adapter, of.model),
});

/** How close the judge is to the closest model the configuration's trials ran on. */
function closenessOf(
  { ran }: Measured,
  { adapter, model }: Quality,
): JudgeCloseness | undefined {
  const judge = withFamily({ adapter, model });
  const found = new Set(
    ran
      .flatMap(({ models = [] }) => models)
      .map(
        ({ harness, asked, answered }) =>
          CLOSENESS[
            independence(
              judge,
              withFamily({ adapter: harness, model: answered ?? asked }),
            )
          ],
      ),
  );
  const closest = ["Same model", "Same company", "Other company"] as const;
  return closest.find((one) => found.has(one));
}

function timeOf({ ran }: Measured): string | undefined {
  const times = ran.flatMap(({ durationMs }) => durationMs ?? []);
  return times.length === 0
    ? undefined
    : timeText(times.reduce((a, b) => a + b, 0) / times.length);
}

/** A mean with its range, where there are draws for one. */
function scoreOf(
  value: number,
  values: readonly number[] | undefined,
  words: (range: VerdictScore["range"]) => string,
): VerdictScore {
  const score: VerdictScore = { value: tidy(value), text: "" };
  if (values !== undefined) score.range = rangeOf(values);
  score.text = words(score.range);
  return score;
}

const capital = (text: string): string =>
  text.slice(0, 1).toUpperCase() + text.slice(1);

interface Rating {
  shown: VerdictConfiguration;
  /** Absent for a configuration without a range. */
  rated?: Rated;
}

/** The scores of one configuration, and its Overall in each draw. */
function rate(
  one: Measured,
  draws: Draws | undefined,
  quality: Quality | undefined,
): Rating {
  const { sum: passed, of } = totalOf(passes(one));
  const shown: VerdictConfiguration = {
    name: one.name,
    passed,
    counted: of,
    correctness: null,
    overall: null,
    cost: costOf(one),
    outOfTime: one.outOfTime,
  };
  const time = timeOf(one);
  if (time !== undefined) shown.time = time;
  if (of === 0) return { shown };
  const correct = draws && meansOf(passes(one), draws);
  shown.correctness = scoreOf(passed / of, correct, (range) =>
    [`${passed} of ${of}`, ...(range ? [percentRange(range)] : [])].join(", "),
  );
  let value = passed / of;
  let overall = correct;
  if (quality !== undefined) {
    const graded = totalOf(grades(one));
    const mean = graded.sum / graded.of;
    const means = draws && meansOf(grades(one), draws);
    const words = (range: VerdictScore["range"]) =>
      range === undefined ? "" : capital(scoreRange(range));
    shown.quality = scoreOf(mean, means, words);
    value = (value + mean) / 2;
    overall = correct?.map((share, i) => (share + (means?.[i] ?? NaN)) / 2);
    shown.overall = scoreOf(value, overall, words);
    const judge = closenessOf(one, quality);
    if (judge !== undefined) shown.judge = judge;
  } else shown.overall = shown.correctness;
  return overall === undefined
    ? { shown }
    : { shown, rated: { shown, overall: tidy(value), draws: overall } };
}

/** Why the run names nothing; undefined when it can. */
function whyNone(report: BenchReport, run: MeasuredRun): string | undefined {
  const { configurations } = run;
  if (report.run?.state === "cancelled")
    return "The run was cancelled, so its trials do not compare the configurations.";
  if (report.run?.kind === "try-out")
    return "This is a try-out: one configuration with one trial for each task. It compares nothing.";
  const nothing = configurations.filter((c) => tasksIn(c) === 0);
  if (nothing.length > 0)
    return `${listed(nothing.map(({ name }) => name))} measured nothing: no trial of ${nothing.length === 1 ? "it" : "them"} counts.`;
  const tasks = report.tasks.filter(({ selected }) => selected).length;
  if (tasks < LEAST_TASKS || report.trialsPerTask < LEAST_TRIALS)
    return `The run has ${counted(tasks, "task")} and ${counted(report.trialsPerTask, "trial")} for each. With fewer than ${LEAST_TASKS} tasks or ${LEAST_TRIALS} trials a better configuration cannot be told from chance.`;
  if (configurations.length < 2)
    return "The run has one configuration, so there is nothing to compare it with.";
  const small = configurations.find((c) => !isLarge(report, c));
  return small === undefined
    ? undefined
    : `The trials of ${small.name} that count are of ${counted(tasksIn(small), "task")}. With fewer than ${LEAST_TASKS} a better configuration cannot be told from chance.`;
}

function taskOf(
  { slug, title }: BenchReport["tasks"][number],
  { run, at, graded }: { run: MeasuredRun; at: number; graded: boolean },
): VerdictTask {
  const cells = run.configurations.map(({ name, tasks }) => {
    const { passed, grades: given } = tasks[at] ?? {
      passed: { sum: 0, of: 0 },
      grades: { sum: 0, of: 0 },
    };
    const cell: VerdictTask["cells"][number] = {
      configuration: name,
      passed: passed.sum,
      counted: passed.of,
    };
    if (graded && given.of > 0) cell.grade = tidy(given.sum / given.of);
    return cell;
  });
  const task: VerdictTask = { slug, title, cells };
  if (cells.length > 0 && cells.every((c) => c.counted > 0 && c.passed === 0))
    task.check = true;
  return task;
}

function checkText(tasks: readonly VerdictTask[]): string | undefined {
  const failed = tasks.filter(({ check }) => check === true);
  const [only] = failed;
  if (only === undefined) return undefined;
  return failed.length === 1
    ? `${only.title} failed in every configuration. It counts as failed: look whether the fault is in the task.`
    : `${failed.length} tasks failed in every configuration: ${listed(failed.map(({ title }) => title))}. They count as failed: look whether the fault is in the tasks.`;
}

/** What Overall is, and why it is correctness alone where it is. */
function overallText(
  report: BenchReport,
  run: MeasuredRun,
  quality: Quality | undefined,
): string {
  if (quality !== undefined)
    return "Overall is the average of correctness and quality.";
  const ungraded = run.configurations.filter(
    (one) => totalOf(grades(one)).of === 0,
  );
  if (report.quality !== undefined)
    return `Overall is correctness alone: ${report.quality.scorer} graded no trial of ${listed(ungraded.map(({ name }) => name))}.`;
  return report.trials.some(({ judge }) => judge.graded === true)
    ? "Overall is correctness alone: the judge that graded the trials is not validated, so its grades are not shown."
    : "Overall is correctness alone: no validated scorer graded the trials.";
}

export function verdictOf(report: BenchReport): BenchVerdict {
  const run = measuredRun(report);
  const { configurations } = run;
  const everyGraded = configurations.every(
    (one) => totalOf(grades(one)).of > 0,
  );
  const quality = everyGraded ? report.quality : undefined;
  const tasks = report.tasks.filter(({ selected }) => selected);
  const draws = configurations.some((one) => isLarge(report, one))
    ? drawTasks(tasks.length)
    : undefined;
  const rates = configurations.map((one) =>
    rate(one, isLarge(report, one) ? draws : undefined, quality),
  );
  const shown = rates.map((one) => one.shown);
  const byTask = tasks.map((task, at) =>
    taskOf(task, { run, at, graded: quality !== undefined }),
  );
  const verdict: BenchVerdict = {
    summary: summaryOf(shown, restSentence(run)),
    trials: { counted: run.counted, planned: run.planned, notes: run.notes },
    overall: overallText(report, run, quality),
    configurations: shown,
    tasks: byTask,
  };
  const why = whyNone(report, run);
  const found =
    why === undefined
      ? recommend(
          rates.flatMap(({ rated }) => rated ?? []),
          quality === undefined ? "correctness" : "Overall",
        )
      : undefined;
  if (why !== undefined) verdict.why = why;
  if (found !== undefined) verdict.recommendation = found;
  if (quality !== undefined)
    verdict.quality = { scorer: quality.scorer, judge: quality.model };
  const check = checkText(byTask);
  if (check !== undefined) verdict.check = check;
  return verdict;
}
