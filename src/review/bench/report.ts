/** The Markdown report of `ofs bench reviewers`. */
import type { KeyScore } from "./key-score.js";
import type { ReviewRecord, ReviewerBenchReport } from "./run.js";
import type { ReviewFinding } from "./score.js";

const num = (n: number | null, digits = 0) =>
  n === null ? "n/a" : digits > 0 ? n.toFixed(digits) : String(n);

/** What kind of case a row is of, after its id. */
function kindNote(c: ReviewerBenchReport["cases"][number]): string {
  if (c.defects !== undefined)
    return c.defects === 0 ? " (key: clean)" : ` (key: ${c.defects} planted)`;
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

function defectText(d: KeyScore["defects"][number]): string {
  if (!d.caught) return `${d.id} missed`;
  if (d.severity === "minor")
    return `${d.id} ${d.blocked ? "caught, over-strict" : "caught"}`;
  return `${d.id} ${d.blocked ? "caught and blocked" : "found, not blocked"}`;
}

/** `d1 caught and blocked, d2 missed`: how the review did on each defect of the key. */
function defectsText(r: ReviewRecord, key: KeyScore): string {
  if (r.verdict === null) return "no valid result";
  if (key.clean) return key.falseAlarm ? "clean: false alarm" : "clean";
  return key.defects.map(defectText).join(", ");
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The findings of a review that match no defect, one line each. */
function strayLines(r: ReviewRecord, key: KeyScore): string[] {
  const line = (f: ReviewFinding, lure = "") => {
    const kind = f.blocks === "none" ? "note" : `blocks as ${f.blocks}`;
    return `- ${r.case} / ${r.config} (run ${r.run}), ${kind}${lure}: ${f.file}:${f.line} ${oneLine(f.description)}`;
  };
  return [
    ...key.unmatched.map((f) => line(f)),
    ...key.tempting.flatMap((t) =>
      t.findings.map((f) => line(f, `, tempting ("${oneLine(t.what)}")`)),
    ),
  ];
}

/** The section on the cases with a key; nothing when there is none. */
function keyLines(report: ReviewerBenchReport): string[] {
  const reviews = report.reviews.flatMap((r) =>
    r.key ? [{ r, key: r.key }] : [],
  );
  if (reviews.length === 0) return [];
  const configRows = report.configs.flatMap(({ config, key }) => {
    if (!key) return [];
    const { blocking: b, minor: m, unmatched } = key;
    const stray = (of: "blocking" | "notes") =>
      unmatched.reduce((sum, u) => sum + u[of], 0);
    return [
      `| ${config} | ${b.caught} / ${b.planted} | ${b.blocked} / ${b.planted} | ${m.caught} / ${m.planted} | ${m.overStrict} | ${key.falseAlarms} / ${key.clean} | ${stray("blocking")} | ${stray("notes")} |`,
    ];
  });
  const strays = reviews.flatMap(({ r, key }) => strayLines(r, key));
  return [
    "## Against the keys",
    "",
    "A case with a key is scored per defect; it is counted here, and not in the catches and false alarms above. Unmatched findings match no defect. docs/benchmarks.md has the matching rule and each score.",
    "",
    "| config | blocking caught / planted | blocked / blocking | minor caught / planted | over-strict | false alarms / clean | unmatched blocking | unmatched notes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...configRows,
    "",
    "| case | config | run | defects | unmatched blocking | unmatched notes |",
    "| --- | --- | --- | --- | --- | --- |",
    ...reviews.map(
      ({ r, key }) =>
        `| ${r.case} | ${r.config} | ${r.run} | ${defectsText(r, key)} | ${key.unmatchedBlocking} | ${key.unmatchedNotes} |`,
    ),
    "",
    ...(strays.length > 0
      ? ["Findings that match no defect:", "", ...strays, ""]
      : []),
  ];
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
    ...keyLines(report),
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
