/** Which trials of a benchmark run count, and what became of the others, for its verdict. */
import { cellKey } from "./bench-run.js";
import type { BenchReport, TrialRecord } from "./report.js";
import type { TaskSum } from "./verdict-draws.js";
import { counted } from "./verdict-words.js";

/** The trials of one configuration on one task. */
interface TaskTrials {
  passed: TaskSum;
  grades: TaskSum;
}

/** What one configuration measured. */
export interface Measured {
  name: string;
  /** One for each task of the run, in its order. */
  tasks: TaskTrials[];
  /** The trials of it that ran, whether or not they count. */
  ran: TrialRecord[];
  /** The attempts that were cut, run again or not: no trial counts them, and they were paid for. */
  cut: TrialRecord[];
  /** Trials of it that ran out of time; each counts as failed. */
  outOfTime: number;
}

/** The trials that do not simply count, by what a reader is told of them. */
interface Tally {
  outOfTime: number;
  atGate: number;
  /** Left out, by the reason. */
  leftOut: Map<string, number>;
  neverStarted: number;
}

export interface MeasuredRun {
  configurations: Measured[];
  planned: number;
  counted: number;
  outOfTime: number;
  neverStarted: number;
  notes: string[];
}

const LONGEST_REASON = 160;
/** With more reasons than this and one, the most frequent are named and the others are summed up. */
const MOST_REASONS = 3;

function short(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= LONGEST_REASON
    ? line
    : `${line.slice(0, LONGEST_REASON)}...`;
}

function whyNotStarted({ reason, work, cut }: TrialRecord): string {
  // Its turns were counted and measured nothing (`no-work.ts`).
  if (work !== undefined) return "the provider refused";
  if (cut === true) return `it was cut (${short(reason ?? "no reason given")})`;
  return short(reason ?? "no reason was recorded");
}

/** Whether a check decided the trial: 1, 0, or left out, which is noted. */
function resultOf(trial: TrialRecord | undefined, tally: Tally): 0 | 1 | null {
  const leave = (why: string): null => {
    tally.leftOut.set(why, (tally.leftOut.get(why) ?? 0) + 1);
    return null;
  };
  if (trial === undefined || !trial.ran) {
    tally.neverStarted += 1;
    const why =
      trial === undefined ? "the report has no record" : whyNotStarted(trial);
    return leave(`never started: ${why}`);
  }
  if (trial.outcome === "pass") return 1;
  // The run broke under the agent, or its task has no check: nothing says whether it was right.
  if (trial.outcome === "error") return leave("broke off with an error");
  if (trial.outcome === "judge-only") return leave("had no check to pass");
  if (trial.timedOut === true) tally.outOfTime += 1;
  if (trial.outcome === "needs_human") tally.atGate += 1;
  return 0;
}

const said = ([why, trials]: [string, number]) => `${trials} ${why}`;

/** Why trials were left out. A reason can hold a path or an output line, and so differ for each trial. */
function reasonsOf(leftOut: Tally["leftOut"]): string[] {
  if (leftOut.size <= MOST_REASONS + 1) return [...leftOut].map(said);
  const ranked = [...leftOut].toSorted(([, a], [, b]) => b - a);
  const others = ranked.slice(MOST_REASONS);
  const trials = others.reduce((sum, [, of]) => sum + of, 0);
  return [
    ...ranked.slice(0, MOST_REASONS).map(said),
    `${trials} left out for ${others.length} other reasons`,
  ];
}

const notesOf = ({ outOfTime, atGate, leftOut }: Tally): string[] => [
  ...(outOfTime > 0
    ? [
        `${outOfTime} ran out of time and ${outOfTime === 1 ? "scores" : "score"} 0`,
      ]
    : []),
  ...(atGate > 0
    ? [
        `${atGate} stopped at a gate without an answer and ${atGate === 1 ? "scores" : "score"} 0`,
      ]
    : []),
  ...reasonsOf(leftOut),
];

/** The trials of the plan, each by its last attempt: a trial that was cut and run again is one. */
export function measuredRun(report: BenchReport): MeasuredRun {
  const last = new Map<string, TrialRecord>();
  for (const trial of report.trials) {
    const at = cellKey(trial);
    if (trial.cut !== true || !last.has(at)) last.set(at, trial);
  }
  const cut = report.trials.filter(
    (one) => one.cut === true || last.get(cellKey(one)) !== one,
  );
  const tally: Tally = {
    outOfTime: 0,
    atGate: 0,
    leftOut: new Map(),
    neverStarted: 0,
  };
  let planned = 0;
  const tasks = report.tasks.filter(({ selected }) => selected);
  const configurations = report.configurations
    .filter(({ selected }) => selected)
    .map(({ name }): Measured => {
      const ran: TrialRecord[] = [];
      const before = tally.outOfTime;
      const sums = tasks.map(({ slug }): TaskTrials => {
        const passed = { sum: 0, of: 0 };
        const grades = { sum: 0, of: 0 };
        for (let trial = 1; trial <= report.trialsPerTask; trial += 1) {
          planned += 1;
          const record = last.get(
            cellKey({ configuration: name, task: slug, trial }),
          );
          if (record?.ran === true) ran.push(record);
          const result = resultOf(record, tally);
          if (result === null) continue;
          passed.sum += result;
          passed.of += 1;
          if (report.quality === undefined || record?.grade === undefined)
            continue;
          grades.sum += record.grade;
          grades.of += 1;
        }
        return { passed, grades };
      });
      return {
        name,
        tasks: sums,
        ran,
        cut: cut.filter(({ configuration }) => configuration === name),
        outOfTime: tally.outOfTime - before,
      };
    });
  const { outOfTime, neverStarted } = tally;
  return {
    configurations,
    planned,
    counted: totalOf(
      configurations.flatMap((c) => c.tasks.map((t) => t.passed)),
    ).of,
    outOfTime,
    neverStarted,
    notes: notesOf(tally),
  };
}

export const totalOf = (sums: readonly TaskSum[]): TaskSum =>
  sums.reduce((a, b) => ({ sum: a.sum + b.sum, of: a.of + b.of }), {
    sum: 0,
    of: 0,
  });

/** `6 trials ran out of time and score 0, and 2 never started and are left out.`; empty when all ran. */
export function restSentence(run: MeasuredRun): string {
  const { outOfTime, neverStarted } = run;
  const parts: string[] = [];
  if (outOfTime > 0)
    parts.push(
      `${counted(outOfTime, "trial")} ran out of time and ${outOfTime === 1 ? "scores" : "score"} 0`,
    );
  if (neverStarted > 0)
    parts.push(
      `${counted(neverStarted, "trial")} never started and ${neverStarted === 1 ? "is" : "are"} left out`,
    );
  return parts.length === 0 ? "" : `${parts.join(", and ")}.`;
}
