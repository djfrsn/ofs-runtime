// What checking a change cost in a week, from the runs of the workflow `ci` that forge.mjs read, and
// how that is written beside other weeks (docs/quality.md, "What checking costs"). Every function
// here is pure.
export const WEEK = 7 * 24 * 60 * 60 * 1000;
/** A week with fewer is compared with nothing. */
const RUNS_NEEDED = 20;
const CHANGES_NEEDED = 10;
/** The job that only asks whether there is anything to test. */
const ASKS = "landed";
/** The job that runs once the result is known, so nobody waits for it. */
const AFTER = "job-times";
const NONE = "–";

const sum = (values) => values.reduce((total, value) => total + value, 0);

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const [below, above] = [Math.floor((sorted.length - 1) / 2), Math.floor(sorted.length / 2)];
  return sorted.length === 0 ? 0 : (sorted[below] + sorted[above]) / 2;
}

const groupsOf = (jobs, by) => [...new Set(jobs.map((job) => job[by]))].toSorted();
const minutesOf = (jobs) => sum(jobs.map(({ minutes }) => minutes));

/** For each system, or job, that any of the runs used: `measure` of the minutes each run spent there. */
function spread(runs, by, measure) {
  const names = groupsOf(runs.flatMap(({ jobs }) => jobs), by);
  return Object.fromEntries(
    names.map((name) => [
      name,
      measure(runs.map(({ jobs }) => minutesOf(jobs.filter((job) => job[by] === name)))),
    ]),
  );
}

/**
 * One week. `runs` are the runs that ended, each with the jobs that ran, or without `jobs` when the
 * forge has them no more. `landed` is how many changes landed. A run that found its commit on main
 * already tested nothing: it counts in the sum and in no median.
 */
export function weekOf({ from, to, runs, landed, sourceFiles, testFiles }) {
  const read = runs.filter(({ jobs }) => jobs !== undefined);
  const tested = read.filter(({ jobs }) => jobs.some(({ name }) => name !== ASKS));
  // Again after a failure, a run says nothing of how long a result takes.
  const good = tested.filter(({ conclusion, attempt }) => conclusion === "success" && attempt === 1);
  // For each landed change. What could not be read is taken to cost what the others did.
  const each = (values) =>
    landed === 0 || read.length === 0
      ? undefined
      : (sum(values) * runs.length) / read.length / landed;
  return {
    from,
    to,
    landed,
    sourceFiles,
    testFiles,
    ended: runs.length,
    read: read.length,
    good: good.length,
    enough: good.length >= RUNS_NEEDED && landed >= CHANGES_NEEDED,
    run: median(good.map(({ jobs }) => minutesOf(jobs))),
    runBySystem: spread(good, "system", median),
    // Of the runs that had the job: one can be new, and one runs on main only.
    runByJob: spread(good, "name", (minutes) => median(minutes.filter((spent) => spent > 0))),
    runsForChange: each(tested.map(() => 1)),
    change: each(read.map(({ jobs }) => minutesOf(jobs))),
    changeBySystem: spread(read, "system", each),
    wait: median(
      good.map(({ created, jobs }) => {
        const ends = jobs.filter(({ name }) => name !== AFTER).map(({ ended }) => ended);
        return (Math.max(...ends) - created) / 60_000;
      }),
    ),
  };
}

/** The two numbers the loop judges by, with their names. */
export const MEASURES = {
  minutes: { of: ({ change }) => change, name: "Machine minutes for each landed change" },
  wait: { of: ({ wait }) => wait, name: "The wait for a result" },
};

const day = (time) => new Date(time).toISOString().slice(0, 16).replace("T", " ");
export const span = ({ from, to }) => `${day(from)} to ${day(to)}`;
export const number = (value) => value.toFixed(value < 100 ? 1 : 0);

/** The value of a week beside this one's: how far this week's is over it, where both have enough runs. */
function beside(value, own, week, now) {
  if (value === undefined) return NONE;
  const text = number(value);
  if (week === now || !week.enough || !now.enough || !own || !value) return text;
  const over = Math.round((own / value - 1) * 100);
  return `${text} (now ${over < 0 ? "" : "+"}${over}%)`;
}

/**
 * The weeks as a table of Markdown, this week first. `columns` are `{ title, week }`; with
 * `byJob` a row for each job too.
 */
export function table(columns, byJob) {
  const now = columns[0].week;
  const row = (label, of, write = beside) =>
    `| ${[label, ...columns.map(({ week }) => write(of(week), of(now), week, now))].join(" | ")} |`;
  const count = (value) => String(value);
  const under = (key) =>
    [...new Set(columns.flatMap(({ week }) => Object.keys(week[key])))]
      .toSorted()
      .map((name) => row(`- ${name}`, (week) => week[key][name]));
  const few = ({ enough }) => (enough ? "" : ", too few to compare");
  return [
    `| | ${columns.map(({ title }) => title).join(" | ")} |`,
    `|${" --- |".repeat(columns.length + 1)}`,
    row("From and to, UTC", span, count),
    row("Runs read, of those that ended", (week) => `${week.read} of ${week.ended}`, count),
    row("Of them tested and passed at the first attempt", (week) => `${week.good}${few(week)}`, count),
    row("Changes landed", ({ landed }) => landed, count),
    row("Machine minutes of a run (median)", ({ run }) => run),
    ...under("runBySystem"),
    row("Runs for each landed change", ({ runsForChange }) => runsForChange),
    row(MEASURES.minutes.name, MEASURES.minutes.of),
    ...under("changeBySystem"),
    row(`${MEASURES.wait.name}, minutes (median)`, MEASURES.wait.of),
    row("Source files at its end", ({ sourceFiles }) => sourceFiles, count),
    row("Test files at its end", ({ testFiles }) => testFiles, count),
    ...(byJob ? ["| **Minutes of each job in a run (median)** |", ...under("runByJob")] : []),
  ].join("\n");
}
