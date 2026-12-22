/** The Markdown report of `ofs bench reviewers`. */
import type { ReviewRecord, ReviewerBenchReport } from "./run.js";

const num = (n: number | null, digits = 0) =>
  n === null ? "n/a" : digits > 0 ? n.toFixed(digits) : String(n);

/** What kind of case a row is of, after its id. */
function kindNote(c: ReviewerBenchReport["cases"][number]): string {
  if (c.replay) return " (replay)";
  return c.planted ? "" : " (clean)";
}

function verdictText(r: ReviewRecord): string {
  if (r.verdict === null) return "no valid result";
  return r.corrected ? `${r.verdict} (corrected)` : r.verdict;
}

/** `AC1 met, AC2 not met`: the answer per criterion. */
function criteriaText(r: ReviewRecord): string {
  if (r.criteria.length === 0) return "-";
  return r.criteria
    .map((c) => `${c.id} ${c.met ? "met" : "not met"}`)
    .join(", ");
}

export function renderReviewerMarkdown(report: ReviewerBenchReport): string {
  const lines = [
    "# Reviewer catch rate",
    "",
    `Run started ${report.startedAt}. A catch: verdict changes_requested and a finding at the planted file, within ${report.tolerance} lines of the planted range. On a clean case anything but approved is a false alarm. A replayed case (plain files) has no expected outcome and counts as neither.`,
    "",
    "A cost with `~` is an estimate: the adapter reported tokens and no cost, and the tokens were priced at the built-in price of the model.",
    "",
    "| config | adapter / model | caught / planted | false alarms / clean | errors | time (s) | input tokens | output tokens | cost (USD) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.configs.map(
      (c) =>
        `| ${c.config} | ${c.adapter} / ${c.model} | ${c.caught} / ${c.planted} | ${c.falseAlarms} / ${c.clean} | ${c.errors} | ${(c.durationMs / 1000).toFixed(1)} | ${num(c.usage.inputTokens)} | ${num(c.usage.outputTokens)} | ${c.usage.costEstimated ? "~" : ""}${num(c.usage.costUsd, 4)} |`,
    ),
    "",
    "## Per case",
    "",
    `| case | ${report.configs.map((c) => c.config).join(" | ")} |`,
    `| --- |${report.configs.map(() => " --- |").join("")}`,
    ...report.cases.map((c) => {
      const cells = report.configs.map((cfg) => {
        const runs = report.reviews
          .filter((r) => r.config === cfg.config && r.case === c.id)
          .map((r) => r.outcome);
        return runs.length === 0 ? "-" : runs.join(", ");
      });
      return `| ${c.id}${kindNote(c)} | ${cells.join(" | ")} |`;
    }),
    "",
    "## Per review",
    "",
    "The verdict is the one the runtime derives: changes_requested exactly when a criterion is not met or a finding blocks.",
    "",
    "| case | config | run | verdict | blocking | notes | criteria |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...report.reviews.map(
      (r) =>
        `| ${r.case} | ${r.config} | ${r.run} | ${verdictText(r)} | ${r.blocking} | ${r.notes} | ${criteriaText(r)} |`,
    ),
    "",
  ];
  return lines.join("\n");
}
