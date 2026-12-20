/**
 * The reviews of a task as one self-contained HTML document, for the pull request artifacts of a
 * delivery (docs/delivery.md): every round of every review stage, with its verdict and its
 * findings — file, line, severity and description.
 *
 * Built from the task's event log alone, by the runtime, with no model call. Like the evidence
 * sheet it holds no script, loads nothing from anywhere (a Content-Security-Policy forbids it),
 * has its styles inline, works in light and dark mode, and HTML-escapes every value. It holds no
 * time stamp and no path of this machine.
 */
import { escapeHtml } from "../proof/sheet.js";
import { earlierReviews, type EarlierReview } from "../review/rounds.js";
import { reviewStagesOf } from "../review/rounds.js";
import type { LogEvent } from "./test-plan.js";

const h = escapeHtml;

const STYLE = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1d2125; --muted: #5d6670; --line: #d9dde1; --card: #f6f7f8;
  --ok: #1f7a3d; --bad: #b42318; --warn: #946200; --info: #3a5a8c; }
@media (prefers-color-scheme: dark) { :root { --bg: #15181b; --fg: #e4e7ea; --muted: #9aa3ad; --line: #30363d; --card: #1d2226;
  --ok: #5cc983; --bad: #ff7b72; --warn: #e3b341; --info: #8fb3e8; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 980px; padding: 24px; background: var(--bg); color: var(--fg);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 28px 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
h3 { font-size: 15px; margin: 0 0 6px; }
.meta { color: var(--muted); font-size: 13px; margin: 4px 0; }
.round { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 12px; margin: 12px 0; }
.verdict { display: inline-block; min-width: 150px; text-align: center; font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 10px; border: 1px solid currentColor; }
.verdict.approved { color: var(--ok); } .verdict.changes_requested { color: var(--warn); }
.severity.high { color: var(--bad); font-weight: 600; } .severity.medium { color: var(--warn); } .severity.low { color: var(--info); }
code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px; }
table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
footer { color: var(--muted); font-size: 12px; margin-top: 32px; }
`;

/** The verdict of one round, as a reader sees it. */
function verdictHtml(verdict: EarlierReview["verdict"]): string {
  return `<span class="verdict ${h(verdict)}">${h(verdict === "approved" ? "approved" : "changes requested")}</span>`;
}

/** The findings of one round: the file and line each names, its severity and its text. */
function findingsHtml(review: EarlierReview): string {
  if (review.findings.length === 0) return "<p>No findings.</p>";
  const rows = review.findings.map(
    (f) =>
      `<tr><td><code>${h(f.file)}:${h(f.line)}</code></td><td class="severity ${h(f.severity)}">${h(f.severity)}</td><td>${h(f.description)}</td></tr>`,
  );
  return `<table><thead><tr><th>Where</th><th>Severity</th><th>What it says</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** One round of one review stage. */
function roundHtml(review: EarlierReview, number: number): string {
  return [
    '<section class="round">',
    `<h3>${verdictHtml(review.verdict)} Review ${h(number)}</h3>`,
    `<p class="meta">entry ${h(review.visit)} of the stage · ${h(review.findings.length)} finding(s)</p>`,
    findingsHtml(review),
    "</section>",
  ].join("\n");
}

/** The rounds one review stage made, oldest first. */
interface StageRounds {
  stage: string;
  reviews: EarlierReview[];
}

/** Every round of one review stage, newest last. */
function stageHtml(of: StageRounds, several: boolean): string {
  const head = several ? `<h2>Stage ${h(of.stage)}</h2>` : "";
  return [head, ...of.reviews.map((r, i) => roundHtml(r, i + 1))].join("\n");
}

/**
 * The reviews of the task as one HTML document, or undefined when its log holds **no round**: a
 * delivery publishes nothing it has nothing to say with (349).
 *
 * A stage whose review was skipped counts as none, whether the policy skipped it for low risk
 * (`review.skipped`) or the stage itself returned a skipped result: the log then names a review
 * stage and holds no verdict and no finding, and a document saying "no review" is not a document
 * a reader of the pull request is owed.
 */
export function reviewDocument(
  events: readonly LogEvent[],
  taskId: string,
): string | undefined {
  const stages: StageRounds[] = reviewStagesOf(events)
    .map((stage) => ({
      stage,
      reviews: earlierReviews(events, stage, Number.MAX_SAFE_INTEGER),
    }))
    .filter((of) => of.reviews.length > 0);
  if (stages.length === 0) return undefined;
  const rounds = stages.reduce((sum, of) => sum + of.reviews.length, 0);
  const body = stages.map((of) => stageHtml(of, stages.length > 1)).join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="color-scheme" content="light dark">
<title>Reviews: ${h(taskId)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>Reviews of task ${h(taskId)}</h1>
<p class="meta">${h(rounds)} review(s) by ${h(stages.length)} review stage(s), oldest first</p>
</header>
${body}
<footer>Generated by ofs-runtime from the task's event log. Every verdict and finding above is the one the review stage returned; nothing was added to it.</footer>
</body>
</html>
`;
}
