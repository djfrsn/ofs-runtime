/**
 * The evidence sheet: one self-contained HTML file per task, generated from the task's event log
 * (and the blobs its events reference). No scripts, no network: styles are inline, images and
 * videos are data URIs, and a Content-Security-Policy forbids loading anything else. Every value
 * is HTML-escaped. Nothing time- or machine-specific is printed (no times, no absolute paths).
 */
import { z } from "zod";
import type { TextRef } from "../exec/events.js";
import {
  proofSummary,
  type CriterionSummary,
  type LooseEvent,
  type ProofSummary,
  type SummaryStatus,
} from "./summary.js";
import type {
  EvidenceFile,
  MetricResult,
  MutationResult,
  ProofRun,
} from "./types.js";

/** Images up to this size are inlined. */
const INLINE_IMAGE_BYTES = 10 * 1024 * 1024;
/** Videos up to this size are inlined; larger ones are listed by digest. */
export const INLINE_VIDEO_BYTES = 5 * 1024 * 1024;
const OUTPUT_TAIL = 2000;

export interface SheetOptions {
  /** Reads a blob by reference (`blobs/<sha256>`); undefined when it is missing. */
  readBlob?: (ref: string) => Buffer | undefined;
}

/** Every value of a generated document goes through this (the reviews document too). */
export function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const h = escapeHtml;

const STATUS_LABEL = {
  passed: "pass",
  failed: "fail",
  unproven: "unproven",
  needs_human: "needs human",
  not_collected: "not collected",
} satisfies Record<SummaryStatus, string>;

function badge(status: SummaryStatus): string {
  return `<span class="badge ${h(status)}">${h(STATUS_LABEL[status])}</span>`;
}

function short(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 12) : "unknown";
}

function code(text: string): string {
  return `<code>${h(text)}</code>`;
}

function outputTail(ref: TextRef, readBlob: SheetOptions["readBlob"]): string {
  let text = ref.text;
  if (text === undefined && ref.blob !== undefined && readBlob)
    text = readBlob(ref.blob)?.toString("utf8");
  if (text === undefined)
    text = ref.excerpt
      ? ref.excerpt.tail !== ""
        ? `…${ref.excerpt.tail}`
        : ref.excerpt.head
      : "";
  return text.length > OUTPUT_TAIL ? `…${text.slice(-OUTPUT_TAIL)}` : text;
}

function runHtml(run: ProofRun, readBlob: SheetOptions["readBlob"]): string {
  const exit = run.timedOut ? "timed out" : `exit ${run.exitCode ?? "none"}`;
  const tail = outputTail(run.output, readBlob).trim();
  return [
    '<div class="run">',
    `<div class="run-head"><span class="label">${h(run.label)}</span> ${code(run.command)} <span class="exit ${run.exitCode === 0 ? "ok" : "bad"}">${h(exit)}</span></div>`,
    `<div class="meta">commit ${h(short(run.commit))} · output sha256 ${h(run.output.sha256)} (${h(run.output.size)} bytes)</div>`,
    tail !== "" ? `<pre>${h(tail)}</pre>` : '<div class="meta">no output</div>',
    "</div>",
  ].join("");
}

function fileHtml(
  file: EvidenceFile,
  readBlob: SheetOptions["readBlob"],
): string {
  const where = file.viewport
    ? ` at ${file.viewport.width}x${file.viewport.height}`
    : "";
  const caption = `<figcaption>${h(file.path)}${h(where)} · sha256 ${h(file.sha256)} · ${h(file.size)} bytes</figcaption>`;
  const bytes =
    file.blob !== null && readBlob ? readBlob(file.blob) : undefined;
  const isImage = file.mediaType.startsWith("image/");
  const isVideo = file.mediaType.startsWith("video/");
  let body: string;
  if (!bytes) {
    body = `<div class="meta">${file.blob === null ? "the file was over the size cap and was not stored" : "the stored file is missing"}; its digest is above</div>`;
  } else if (isImage && bytes.length <= INLINE_IMAGE_BYTES) {
    body = `<img alt="${h(file.path)}" src="data:${h(file.mediaType)};base64,${bytes.toString("base64")}">`;
  } else if (isVideo && bytes.length <= INLINE_VIDEO_BYTES) {
    body = `<video controls src="data:${h(file.mediaType)};base64,${bytes.toString("base64")}"></video>`;
  } else if (isVideo || isImage) {
    body = `<div class="meta">not inlined: ${h(bytes.length)} bytes is over the inline cap of ${h(isVideo ? INLINE_VIDEO_BYTES : INLINE_IMAGE_BYTES)} bytes; the file is kept as ${h(file.blob ?? "")}</div>`;
  } else {
    body = `<div class="meta">${h(file.mediaType)}, kept as ${h(file.blob ?? "")}</div>`;
  }
  return `<figure>${body}${caption}</figure>`;
}

function metricHtml(m: MetricResult): string {
  const rows = [
    `<tr><th>head</th><td>${h(m.head ?? "none")}</td></tr>`,
    m.base !== undefined
      ? `<tr><th>base</th><td>${h(m.base ?? "none")}</td></tr>`
      : "",
    `<tr><th>better</th><td>${h(m.direction)}</td></tr>`,
    m.bound !== undefined
      ? `<tr><th>bound</th><td>${h(m.bound)}</td></tr>`
      : "",
    m.minChange !== undefined
      ? `<tr><th>min change</th><td>${h(m.minChange)}</td></tr>`
      : "",
  ];
  return `<table class="kv">${rows.join("")}</table>`;
}

function mutationHtml(m: MutationResult): string {
  return `<p class="meta">mutation check: ${h(m.killed.length)} of ${h(m.reverted.length)} reverts made the proof fail${m.skipped ? `, ${h(m.skipped)} files not tried` : ""}${m.survived.length ? `; survived: ${h(m.survived.join(", "))}` : ""}</p>`;
}

function criterionHtml(
  c: CriterionSummary,
  readBlob: SheetOptions["readBlob"],
): string {
  const ev = c.evidence;
  const parts = [
    `<section class="criterion" id="criterion-${h(c.id)}">`,
    `<h3>${badge(c.status)} <span class="cid">${h(c.id)}</span> ${h(c.text)}</h3>`,
    `<p class="reason">${h(c.type ?? "no proof method")}: ${h(c.reason)}</p>`,
  ];
  if (ev) {
    if (ev.repository !== null) {
      parts.push(
        `<p class="meta">repository ${h(ev.repository)} · base ${h(short(ev.baseCommit))} · head ${h(short(ev.headCommit))}${ev.stage ? ` · collected in stage ${h(ev.stage)}, visit ${h(ev.visit)}, attempt ${h(ev.attempt)}` : ""}</p>`,
      );
    }
    if (ev.instructions !== undefined)
      parts.push(`<p>Instructions for the person: ${h(ev.instructions)}</p>`);
    if (ev.metric) parts.push(metricHtml(ev.metric));
    if (ev.mutation) parts.push(mutationHtml(ev.mutation));
    for (const run of ev.runs) parts.push(runHtml(run, readBlob));
    if (ev.files.length > 0)
      parts.push(
        `<div class="files">${ev.files.map((f) => fileHtml(f, readBlob)).join("")}</div>`,
      );
  }
  parts.push("</section>");
  return parts.join("\n");
}

/**
 * The fields the sheet prints from the review policy's events; each is printed as it is. A payload
 * that is not an object reads as one without fields.
 */
const RiskComputed = z
  .object({
    tier: z.unknown().optional(),
    mechanicalTier: z.unknown().optional(),
    declaredTier: z.unknown().optional(),
    modelTier: z.unknown().optional(),
    reasons: z.unknown().optional(),
  })
  .catch({});
const ReviewAssigned = z
  .object({
    role: z.unknown().optional(),
    adapter: z.unknown().optional(),
    model: z.unknown().optional(),
    authorAdapter: z.unknown().optional(),
    authorModel: z.unknown().optional(),
    independence: z.unknown().optional(),
    escalated: z.unknown().optional(),
    escalationMissing: z.unknown().optional(),
  })
  .catch({});
const ReviewSkipped = z
  .object({
    tier: z.unknown().optional(),
    reason: z.unknown().optional(),
  })
  .catch({});
const CheckRan = z.object({
  passed: z.unknown().optional(),
  passedBefore: z.unknown().optional(),
});

/** The payload of the latest event of a type (the latest visit); undefined when there is none. */
function latestPayload<T>(
  events: readonly LooseEvent[],
  type: string,
  schema: z.ZodType<T>,
): T | undefined {
  const payload = events.findLast((e) => e.type === type)?.payload;
  return payload ? schema.parse(payload) : undefined;
}

/** A payload value as text, `none` when it is missing. */
function orNone(v: unknown): string {
  return String(v ?? "none");
}

function reviewHtml(events: readonly LooseEvent[]): string {
  const risk = latestPayload(events, "risk.computed", RiskComputed);
  const assigned = latestPayload(events, "review.assigned", ReviewAssigned);
  const skipped = latestPayload(events, "review.skipped", ReviewSkipped);
  const lines: string[] = [];
  if (risk) {
    const reasons = Array.isArray(risk.reasons) ? risk.reasons.map(String) : [];
    lines.push(
      `<p>Risk tier: <strong>${h(risk.tier)}</strong> (mechanical ${h(risk.mechanicalTier ?? "none")}, declared ${h(risk.declaredTier ?? "none")}, model ${h(risk.modelTier ?? "none")})</p>`,
    );
    if (reasons.length > 0)
      lines.push(`<ul>${reasons.map((r) => `<li>${h(r)}</li>`).join("")}</ul>`);
  }
  if (assigned) {
    lines.push(
      `<p>Reviewer: <strong>${h(assigned.role)}</strong> (${h(assigned.adapter)}, ${h(assigned.model)}); author ${h(assigned.authorAdapter)}, ${h(assigned.authorModel)}. Independence: <strong>${h(assigned.independence)}</strong>${assigned.escalated === true ? ", escalated" : ""}${assigned.escalationMissing === true ? ", high risk but no escalation model is set: the standard model reviewed" : ""}.</p>`,
    );
  }
  if (skipped)
    lines.push(
      `<p>Review skipped (tier ${h(skipped.tier)}): ${h(skipped.reason)}</p>`,
    );
  if (!assigned && !skipped) lines.push("<p>No reviewer recorded.</p>");
  return lines.join("\n");
}

const STYLE = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1d2125; --muted: #5d6670; --line: #d9dde1; --card: #f6f7f8;
  --pass: #1f7a3d; --fail: #b42318; --warn: #946200; --info: #3a5a8c; }
@media (prefers-color-scheme: dark) { :root { --bg: #15181b; --fg: #e4e7ea; --muted: #9aa3ad; --line: #30363d; --card: #1d2226;
  --pass: #5cc983; --fail: #ff7b72; --warn: #e3b341; --info: #8fb3e8; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 980px; padding: 24px; background: var(--bg); color: var(--fg);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 28px 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
h3 { font-size: 15px; margin: 0 0 6px; }
.meta, .reason { color: var(--muted); font-size: 13px; margin: 4px 0; }
.verdict { font-size: 16px; margin: 12px 0; padding: 10px 12px; border-radius: 6px; background: var(--card); border-left: 4px solid var(--info); }
.verdict.all { border-left-color: var(--pass); } .verdict.some { border-left-color: var(--warn); }
.badge { display: inline-block; min-width: 92px; text-align: center; font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 10px; border: 1px solid currentColor; }
.badge.passed { color: var(--pass); } .badge.failed { color: var(--fail); } .badge.unproven, .badge.not_collected { color: var(--warn); } .badge.needs_human { color: var(--info); }
.cid { font-family: ui-monospace, Menlo, Consolas, monospace; color: var(--muted); }
.criterion { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 12px; margin: 12px 0; }
.run { margin: 8px 0; } .run-head { font-size: 13px; } .label { font-weight: 600; }
.exit.ok { color: var(--pass); } .exit.bad { color: var(--fail); }
code, pre { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px; }
pre { background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 8px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; max-height: 320px; }
table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
table.kv { width: auto; } figure { margin: 8px 0; } figure img, figure video { max-width: 100%; border: 1px solid var(--line); }
figcaption { color: var(--muted); font-size: 12px; } footer { color: var(--muted); font-size: 12px; margin-top: 32px; }
`;

/** The evidence sheet of a task, from its events. */
export function renderSheet(
  events: readonly LooseEvent[],
  options: SheetOptions = {},
): string {
  const s = proofSummary(events);
  return renderSheetFromSummary(s, events, options);
}

function verdictHtml(s: ProofSummary): string {
  const total = s.criteria.length;
  const passed = s.criteria.filter((c) => c.status === "passed").length;
  return s.allProven
    ? `<div class="verdict all">All ${h(total)} criteria proven by the runtime.</div>`
    : `<div class="verdict some">${h(passed)} of ${h(total)} criteria proven by the runtime${s.plan && !s.plan.approved ? "; the plan was not approved" : ""}.</div>`;
}

/** The line under the title: the task's status and where its plan comes from. */
function statusLine(s: ProofSummary): string {
  const plan = s.plan;
  return `status ${h(s.status)}${plan ? ` · proof plan sha256 ${h(short(plan.digest))} from stage ${h(plan.stage)}${plan.approved ? `, approved at gate ${h(plan.gate)} (${h(plan.approvedChoice ?? "")}) by ${h(plan.approvedBy ?? "")}` : ", not approved"}` : " · no proof plan"}`;
}

/** The commits section: what the evidence was collected on, the runtime's commits, the last head. */
function commitsHtml(s: ProofSummary): string {
  const commits: string[] = [];
  for (const r of s.commits.repositories) {
    commits.push(
      `<tr><td>${h(r.repository)}</td><td>base ${code(r.baseCommit ?? "unknown")}</td><td>head ${code(r.headCommit ?? "unknown")}</td></tr>`,
    );
  }
  const runtimeCommits = s.commits.runtime.map(
    (c) =>
      `<li>${code(c.commit)} in ${h(c.repository)}: work of stage ${h(c.stage ?? "?")} (visit ${h(c.visit)}), ${h(c.pathCount)} file${c.pathCount === 1 ? "" : "s"}</li>`,
  );
  return [
    commits.length > 0
      ? `<table><tbody>${commits.join("")}</tbody></table>`
      : "<p>No evidence was collected on a commit.</p>",
    runtimeCommits.length > 0
      ? `<p>Commits the runtime made:</p><ul>${runtimeCommits.join("")}</ul>`
      : "<p>No runtime commit is recorded in the log.</p>",
    s.commits.finalHead !== null
      ? `<p class="meta">last stage ended at ${code(s.commits.finalHead)}</p>`
      : "",
  ].join("\n");
}

function tamperHtml(s: ProofSummary): string {
  const tamper = s.tamper.map(
    (t) =>
      `<li>${h(t.criterion)}: test file ${code(t.file)} existed on the base commit and was <strong>${h(t.change)}</strong> by the task (${h(t.repository)}, ${h(short(t.baseCommit))}..${h(short(t.headCommit))})</li>`,
  );
  return tamper.length > 0
    ? `<ul>${tamper.join("")}</ul>`
    : "<p>None: no test file named in a proof was modified or deleted.</p>";
}

function ignoredHtml(s: ProofSummary): string {
  const ignored = s.agentEvidenceIgnored.map(
    (a) =>
      `<li>${a.stage ? `stage ${h(a.stage)}, ` : ""}visit ${h(a.visit)}, attempt ${h(a.attempt)}: ${a.keys.map((k) => code(k)).join(", ")}</li>`,
  );
  return ignored.length > 0
    ? `<p>The agent reported results or evidence itself. They were ignored and changed no status:</p><ul>${ignored.join("")}</ul>`
    : "<p>None reported.</p>";
}

function notProvenHtml(s: ProofSummary): string {
  return s.notProven.length > 0
    ? `<ul>${s.notProven.map((n) => `<li>${h(n)}</li>`).join("")}</ul>`
    : "<p>Everything in the plan was proven by the runtime.</p>";
}

function planCommandsHtml(s: ProofSummary): string {
  const plan = s.plan;
  return plan && plan.commands.length > 0
    ? `<h2>Commands of the approved plan</h2><ul>${plan.commands.map((c) => `<li>${code(c)}</li>`).join("")}</ul>`
    : "";
}

function renderSheetFromSummary(
  s: ProofSummary,
  events: readonly LooseEvent[],
  options: SheetOptions,
): string {
  const { readBlob } = options;
  const rows = s.criteria.map(
    (c) =>
      `<tr><td>${badge(c.status)}</td><td class="cid">${h(c.id)}</td><td>${h(c.text)}</td><td>${h(c.type ?? "none")}</td></tr>`,
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'">
<meta name="color-scheme" content="light dark">
<title>Evidence: ${h(s.taskId ?? "task")}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>Evidence for task ${h(s.taskId ?? "")}</h1>
<p class="meta">${statusLine(s)}</p>
</header>
<h2>Request</h2>
<pre>${h(s.request ?? "")}</pre>
${verdictHtml(s)}
<h2>Criteria</h2>
<table><thead><tr><th>Status</th><th>Id</th><th>Criterion</th><th>Proof</th></tr></thead><tbody>
${rows.join("\n")}
</tbody></table>
${s.criteria.map((c) => criterionHtml(c, readBlob)).join("\n")}
<h2>Commits</h2>
${commitsHtml(s)}
<h2>Tamper flags</h2>
${tamperHtml(s)}
<h2>Review</h2>
${reviewHtml(events)}
<h2>Evidence from the agent</h2>
${ignoredHtml(s)}
<h2>What was not proven</h2>
${notProvenHtml(s)}
${planCommandsHtml(s)}
<footer>Generated by ofs-runtime from the task's event log. Every status above comes from commands the runtime ran itself; nothing the agent reported counts.</footer>
</body>
</html>
`;
}

/**
 * A short text summary for a task without a proof plan. `named` is how the caller names the task
 * — its id with its ticket key beside it (`ofs evidence`, decision 403) — and defaults to the
 * id the events hold.
 */
export function renderTextSummary(
  events: readonly LooseEvent[],
  named?: string,
): string {
  const s = proofSummary(events);
  const lines = [
    `${named ?? `task ${s.taskId ?? "?"}`}: no proof plan, so there is no evidence sheet`,
    `  request: ${(s.request ?? "").replace(/\s+/g, " ").trim()}`,
    `  status: ${s.status}`,
  ];
  for (const c of s.commits.runtime)
    lines.push(
      `  runtime commit ${c.commit.slice(0, 12)} in ${c.repository} (stage ${c.stage ?? "?"}, ${c.pathCount} file${c.pathCount === 1 ? "" : "s"})`,
    );
  // An earlier pass that was counted again ran nothing (docs/events.md).
  const checks = events
    .filter((e) => e.type === "check.ran")
    .map((e) => CheckRan.safeParse(e.payload).data)
    .filter((check) => check?.passedBefore === undefined);
  if (checks.length > 0) {
    const passed = checks.filter((check) => check?.passed === true).length;
    lines.push(`  checks run: ${checks.length}, passed: ${passed}`);
  }
  // The review policy's decision, when the task had a review stage (latest visit).
  const risk = latestPayload(events, "risk.computed", RiskComputed);
  const assigned = latestPayload(events, "review.assigned", ReviewAssigned);
  const skipped = latestPayload(events, "review.skipped", ReviewSkipped);
  if (risk)
    lines.push(
      `  risk tier: ${orNone(risk.tier)} (mechanical ${orNone(risk.mechanicalTier)}, declared ${orNone(risk.declaredTier)}, model ${orNone(risk.modelTier)})`,
    );
  if (assigned) {
    lines.push(
      `  reviewer: ${orNone(assigned.adapter)}/${orNone(assigned.model)}, ${orNone(assigned.independence)} from the author on ${orNone(assigned.authorAdapter)}/${orNone(assigned.authorModel)}${assigned.escalated === true ? ", escalated" : ""}${assigned.escalationMissing === true ? ", no escalation model set" : ""}`,
    );
  } else if (skipped) lines.push(`  review skipped: ${orNone(skipped.reason)}`);
  return lines.join("\n") + "\n";
}
