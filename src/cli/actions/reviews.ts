/** The work of `ofs reviews`; `src/cli/commands/reviews.ts` declares the command. */
import {
  isEmptyReport,
  reviewsReport,
  type FindingCount,
  type HighRisk,
  type ReviewCost,
  type ReviewNumbers,
  type ReviewsReport,
  type Spread,
  type TaskCount,
} from "../../numbers/index.js";
import { ReviewsIndex } from "../../ui/server/reviews-index.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { sinceTime, withReadHome } from "../read-home.js";
import { json } from "../shared.js";
import { cutToWidth, displayWidth } from "../text-width.js";

export interface ReviewsFlags {
  factory?: string;
  since?: string;
  json?: boolean;
}

/** How wide a line is at most, but for one with a name that is wider than its column. */
const WIDTH = 80;
/** How much of a category is shown: a reviewer may write any text there. */
const CATEGORY_WIDTH = 32;
/** What stands where there is no value. */
const NONE = "–";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function timeText(ms: number): string {
  if (ms < MINUTE) return `${Math.round(ms / 1000)}s`;
  if (ms < HOUR) return `${(ms / MINUTE).toFixed(1)}m`;
  return `${(ms / HOUR).toFixed(1)}h`;
}

const plainText = (n: number) => String(Math.round(n * 10) / 10);
const shareText = (n: number) => `${Math.round(n * 100)}%`;

/** `mean/median`, and the slowest tenth where `slowest` asks for it. */
function spreadText(
  { mean, median, slowestTenth }: Spread,
  text: (n: number) => string,
  slowest = false,
): string {
  if (mean === null || median === null || slowestTenth === null) return NONE;
  const values = slowest ? [mean, median, slowestTenth] : [mean, median];
  return values.map(text).join("/");
}

/** How often, and in brackets in how many tasks. */
const countText = ({ count, tasks }: TaskCount) =>
  count === 0 ? "0" : `${count} (${tasks.length})`;

/** A text from the log on one line: no control character reaches the terminal. */
const oneLine = (text: string) => text.replace(/\p{Cc}+/gu, " ");

/** One set of numbers with the name of its row. */
interface Row {
  name: string;
  numbers: ReviewNumbers;
}

function rowsOf({ total, models, tiers }: ReviewsReport): Row[] {
  const names = models.map(({ model }) => model);
  return [
    { name: "all reviews", numbers: total },
    ...models.map((numbers) => {
      const { adapter, model } = numbers;
      // The adapter is told only where two of them ran a model of this name.
      const twice = names.indexOf(model) !== names.lastIndexOf(model);
      return { name: twice ? `${model} (${adapter})` : model, numbers };
    }),
    ...tiers.map((numbers) => ({ name: `risk ${numbers.tier}`, numbers })),
  ].map(({ name, numbers }) => ({ name: oneLine(name), numbers }));
}

const padded = (text: string, width: number) =>
  text + " ".repeat(Math.max(0, width - displayWidth(text)));

/** Lines with their columns under each other; the first line is the head. */
function table(lines: readonly (readonly string[])[]): string {
  const widths = (lines[0] ?? []).map((_, i) =>
    Math.max(...lines.map((line) => displayWidth(line[i] ?? ""))),
  );
  return lines
    .map((line) =>
      line
        .map((cell, i) => padded(cell, widths[i] ?? 0))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

/** A table with one line for each row, by what its columns say of the numbers. */
const tableOf = (
  rows: readonly Row[],
  title: string,
  columns: Record<string, (numbers: ReviewNumbers) => string>,
) =>
  table([
    [title, ...Object.keys(columns)],
    ...rows.map(({ name, numbers }) => [
      name,
      ...Object.values(columns).map((cell) => cell(numbers)),
    ]),
  ]);

const usd = (n: number) => `$${n.toFixed(2)}`;

/** The three costs of some numbers, each as `text` writes it. */
const costCells = (
  { cost }: ReviewNumbers,
  text: (cost: ReviewCost) => string,
) => [cost.first, cost.later, cost.perTask].map(text);

/** The costs of each row, and on a line of their own those the runtime estimated. */
function costTable(rows: readonly Row[]): string {
  return table([
    ["cost", "first review", "later review", "a task's reviews"],
    ...rows.flatMap(({ name, numbers }) => {
      const estimated = costCells(numbers, (one) =>
        spreadText(one.estimated, (n) => `~${usd(n)}`),
      );
      const lines = [
        [name, ...costCells(numbers, (one) => spreadText(one.reported, usd))],
      ];
      if (estimated.some((cell) => cell !== NONE))
        lines.push(["  estimated", ...estimated]);
      return lines;
    }),
  ]);
}

/** `high 3 (2)`; the bracket has no number when none is known to have blocked and some may have. */
const findingText = ({ name, count, blocked }: FindingCount) =>
  `${cutToWidth(oneLine(name), CATEGORY_WIDTH)} ${count} (${blocked.count ?? NONE})`;

/** `parts` after `head`, on as many lines as they take, the later ones indented. */
function wrapped(head: string, parts: readonly string[]): string[] {
  const lines = [head];
  parts.forEach((part, i) => {
    const text = i < parts.length - 1 ? `${part},` : part;
    const line = lines.at(-1) ?? "";
    if (i > 0 && displayWidth(`${line} ${text}`) > WIDTH)
      lines.push(`    ${text}`);
    else lines[lines.length - 1] = `${line} ${text}`;
  });
  return lines;
}

function findingLines({ name, numbers }: Row): string[] {
  const { bySeverity, byCategory, foundLate } = numbers.findings;
  if (bySeverity.length === 0) return [`${name}: none`];
  return [
    `${name}: ${foundLate.count ?? NONE} found late`,
    ...wrapped("  severity:", bySeverity.map(findingText)),
    ...wrapped("  category:", byCategory.map(findingText)),
  ];
}

/** The reviews at high risk: what they ran on, and the rules that made their tasks high. */
function highRiskText(high: HighRisk): string {
  if (high.reviews.count === 0) return "no review at high risk";
  const { rules, noRule } = high;
  return [
    table([
      ["high risk", "reviews (tasks)"],
      ["on the escalation", countText(high.escalated)],
      ["no escalation to run on", countText(high.escalationMissing)],
    ]),
    "",
    "tasks made high by each rule, and what it matched",
    ...rules.flatMap(({ rule, count, matched }) =>
      wrapped(`rule ${rule}: ${count} –`, matched.map(oneLine)),
    ),
    ...(noRule.count > 0 ? [`no rule: ${noRule.count}`] : []),
  ].join("\n");
}

const time = (n: Spread) => spreadText(n, timeText, true);

function reportText(report: ReviewsReport): string {
  const { factory, since, total } = report;
  const range = since === null ? "" : ` since ${since}`;
  const none = `no review in ${factory.name}${range}`;
  if (isEmptyReport(report)) return `${none}\n`;
  const rows = rowsOf(report);
  return `${[
    // What follows a review may be in a range that has no review of its own.
    total.reviews.count === 0
      ? `${none}; what follows is of earlier reviews`
      : `reviews of ${factory.name}${range}`,
    "Times are mean/median/slowest tenth, rounds and costs mean/median, counts\n" +
      `"times (tasks)"; ${NONE} is no value. What each means: ofs reviews --help`,
    tableOf(rows, "reviews", {
      "reviews (tasks)": (n) => countText(n.reviews),
      "rounds a task": (n) => spreadText(n.roundsPerTask, plainText),
      "approved in the first": (n) => String(n.approvedFirst.count),
    }),
    highRiskText(report.highRisk),
    tableOf(rows, "time of one review", {
      first: (n) => time(n.time.first),
      later: (n) => time(n.time.later),
    }),
    tableOf(rows, "time per task", {
      "its reviews": (n) => time(n.time.perTask),
      "of its time": (n) => spreadText(n.time.shareOfTask, shareText, true),
      "to next review": (n) => time(n.time.toNextReview),
    }),
    costTable(rows),
    tableOf(rows, "sent back", {
      "by reviewer": (n) => countText(n.sentBackByReviewer),
      "after approval": (n) => countText(n.sentBackAfterApproval),
      "by a gate": (n) => countText(n.sentBackAfterApproval.byGate),
      "by other": (n) => countText(n.sentBackAfterApproval.byOther),
    }),
    `findings, and in brackets how many blocked\n${rows.flatMap(findingLines).join("\n")}`,
  ].join("\n\n")}\n`;
}

export function reviewsAction(
  context: CliContext,
  opts: ReviewsFlags,
): Promise<void> {
  return withReadHome(context, opts.factory, (factory, home) => {
    const since = sinceTime(opts.since);
    // A factory registered and never run has no log yet, and so no review.
    const store = home.storeOrNone(factory);
    const index = store === undefined ? undefined : new ReviewsIndex(store);
    index?.refresh();
    const report = reviewsReport([...(index?.tasks.values() ?? [])], {
      factory,
      since,
      now: home.now(),
    });
    if (opts.json) json(context.io, report);
    else context.io.stdout(reportText(report));
    return EXIT.ok;
  });
}
