/** The verdict of a benchmark run in its Markdown report: its own words and numbers, laid out. */
import { cell } from "./report-notes.js";
import type {
  BenchVerdict,
  VerdictCell,
  VerdictPick,
  VerdictScore,
} from "./verdict-types.js";
import { scoreText } from "./verdict-words.js";

const row = (cells: readonly string[]): string =>
  `| ${cells.map(cell).join(" | ")} |`;

const table = (
  head: readonly string[],
  rows: readonly (readonly string[])[],
): string[] => [row(head), row(head.map(() => "---")), ...rows.map(row)];

const named = ({ name, value, text }: VerdictPick): string =>
  name === undefined ? text : `\`${name}\` (${value ?? ""}). ${text}`;

const score = (one: VerdictScore | null | undefined): string =>
  one === null || one === undefined
    ? "-"
    : [scoreText(one.value), one.text].filter((s) => s !== "").join(": ");

function recommended(verdict: BenchVerdict): string[] {
  const { recommendation, why, configurations } = verdict;
  if (recommendation === undefined)
    return [`**No recommendation.** ${cell(why ?? "")}`];
  const { winner, text, efficient, trades, cheapest, unknownCost } =
    recommendation;
  const overall = configurations.find(({ name }) => name === winner)?.overall;
  return [
    winner === undefined
      ? `**No clear winner.** ${cell(text)}`
      : `**Highest quality**: \`${cell(winner)}\` (Overall ${overall ? scoreText(overall.value) : "not known"}). ${cell(text)}`,
    "",
    `- Most efficient: ${cell(named(efficient))}`,
    ...trades.map((trade) => `  - ${cell(trade)}`),
    `- Lowest cost option: ${cell(named(cheapest))}`,
    ...(unknownCost === undefined ? [] : [`- ${cell(unknownCost)}`]),
  ];
}

const passed = (one: VerdictCell): string =>
  one.counted === 0 ? "-" : `${one.passed} of ${one.counted}`;

const graded = ({ grade }: VerdictCell): string =>
  grade === undefined ? "-" : scoreText(grade);

function taskTables(verdict: BenchVerdict): string[] {
  const { tasks, configurations, quality, check } = verdict;
  const names = configurations.map(({ name }) => name);
  const by = (write: (one: VerdictCell) => string) =>
    tasks.map((task) => [
      task.check === true ? `${task.title} (check this task)` : task.title,
      ...task.cells.map(write),
    ]);
  return [
    "### By task",
    "",
    ...(check === undefined ? [] : [`**Check this task**: ${cell(check)}`, ""]),
    ...table(["Trials passed", ...names], by(passed)),
    ...(quality === undefined
      ? []
      : [
          "",
          `Grades of \`${cell(quality.scorer)}\`, judge ${cell(quality.judge)}:`,
          "",
          ...table(
            ["Grade", ...names],
            [
              [
                "Judge",
                ...configurations.map(({ judge }) => judge ?? "Not known"),
              ],
              ...by(graded),
            ],
          ),
        ]),
  ];
}

/** After a blank line; nothing for a report of an earlier version, which has no verdict. */
export function verdictLines(verdict: BenchVerdict | undefined): string[] {
  if (verdict === undefined) return [];
  const { trials, configurations, quality } = verdict;
  return [
    "",
    "## Result",
    "",
    ...recommended(verdict),
    "",
    cell(verdict.summary),
    "",
    `Counted trials: ${trials.counted} of ${trials.planned}.${trials.notes.map((note) => ` ${cell(note)}.`).join("")}`,
    "",
    verdict.overall,
    "",
    ...table(
      [
        "Configuration",
        "Correctness",
        ...(quality === undefined ? [] : ["Quality"]),
        "Overall",
        "Cost",
        "Time a trial",
        "Out of time",
      ],
      configurations.map((one) => [
        one.name,
        score(one.correctness),
        ...(quality === undefined ? [] : [score(one.quality)]),
        score(one.overall),
        `${one.cost.text} (${one.cost.note.toLowerCase()})`,
        one.time ?? "-",
        one.outOfTime === undefined ? "-" : String(one.outOfTime),
      ]),
    ),
    "",
    ...taskTables(verdict),
  ];
}
