/**
 * `GET /api/task/<id>/evidence`: the acceptance criteria of a task with what its last review and
 * its proofs say of each, its proof plan and its recorded decisions (`evidence-types.ts`).
 * `GET /api/task/<id>/verify`: the task's tables compared with its log, as `ofs verify` does. Both
 * only read.
 *
 * The events are read by type. An answer is built field by field: an evidence payload names blobs
 * of the factory's folder, and none of that is passed on. A run's output is named by its event
 * and the path of the text in it, which the text route of the task serves.
 */
import { z } from "zod";
import { CRITERIA_EVENTS, replacedCriteria } from "../../../exec/answerer.js";
import { verifyTaskState } from "../../../exec/verify.js";
import type { VisitEvent } from "../../../numbers/index.js";
import {
  fieldsOf,
  finiteOf,
  flagOf,
  mappingOf,
  textOf,
} from "../../../numbers/payload.js";
import {
  proofSummary,
  type CriterionSummary,
  type LooseEvent,
  type ProofSummary,
} from "../../../proof/summary.js";
import {
  getTask,
  type TaskDetail,
  withTaskDecisions,
} from "../../../runtime/read.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import type { Route } from "../routes.js";
import { criterionAnswers, reviewVerdict } from "./course.js";
import type { CourseReviewView } from "./course-types.js";
import type {
  CriteriaChangeView,
  CriteriaProposalView,
  CriterionHistoryView,
  CriterionProofView,
  CriterionReviewView,
  EvidenceCriterionView,
  EvidenceDecisionView,
  EvidencePlanView,
  EvidenceReviewView,
  ProofFileView,
  ProofRunView,
  TaskEvidenceResponse,
  TaskVerifyResponse,
  VerifyDifferenceView,
} from "./evidence-types.js";
import { listOf, setIf } from "./lenient-fields.js";
import { findTask } from "./task.js";

/**
 * Event types the evidence of a task is read from: the proof events, the criteria events, the
 * accepted outputs (a review's are among them) and `stage.ended`, whose last head says whether
 * the task went on after its evidence. The task's status and the runtime's commits, which
 * `proofSummary` also gives, are not in this answer, so their events are not read.
 */
const EVIDENCE_EVENT_TYPES: readonly string[] = [
  ...CRITERIA_EVENTS,
  "proof.plan.recorded",
  "proof.plan.approved",
  "proof.evidence.collected",
  "proof.tamper.flagged",
  "stage.ended",
  "output.accepted",
];

const ProofStatus = z.enum([
  "passed",
  "failed",
  "unproven",
  "needs_human",
  "not_collected",
]);
const TamperChange = z.enum(["modified", "deleted"]);

/** The last accepted review of a task, and what it answered per criterion. */
export interface LastReview {
  view: EvidenceReviewView;
  /** Empty for a skipped review and for one from before reviews answered per criterion. */
  answers: CourseReviewView["criteria"];
  /** An answer at a gate replaced the criteria after it: its answers name the earlier ones. */
  criteriaReplaced: boolean;
}

/** The review an `output.accepted` holds; none for the outputs of a stage that is no review. */
function reviewOf(event: VisitEvent): LastReview | undefined {
  if (event.type !== "output.accepted" || event.stage === undefined)
    return undefined;
  const payload = fieldsOf(event.payload);
  const outputs = fieldsOf(payload["outputs"]);
  const verdict = reviewVerdict(outputs);
  if (verdict === undefined) return undefined;
  const skipped = outputs["skipped"] === true;
  const view: EvidenceReviewView = {
    stage: event.stage,
    visit: finiteOf(payload["visit"]) ?? 1,
    at: event.time,
    verdict,
    skipped,
  };
  setIf(view, "adapter", event.adapter);
  setIf(view, "model", event.model);
  return {
    view,
    answers: skipped ? [] : criterionAnswers(outputs),
    criteriaReplaced: false,
  };
}

/** The last accepted review among `events` (in log order), with whether the criteria changed since. */
export function lastReview(
  events: readonly VisitEvent[],
): LastReview | undefined {
  let last: LastReview | undefined;
  for (const event of events) {
    const replaced = replacedCriteria({ ...event, payload: event.payload });
    if (replaced !== undefined && last !== undefined)
      last.criteriaReplaced = true;
    last = reviewOf(event) ?? last;
  }
  return last;
}

/** An event as `proofSummary` reads it. */
function loose(event: VisitEvent): LooseEvent {
  const out: LooseEvent = { type: event.type, payload: event.payload };
  setIf(out, "stage", event.stage);
  setIf(out, "taskId", event.taskId);
  return out;
}

/**
 * The id of the `proof.evidence.collected` event the summary took a criterion's evidence from:
 * the last one of that criterion, plan and collection. "" when the log gives that event no id.
 */
function evidenceEvent(
  events: readonly VisitEvent[],
  evidence: NonNullable<CriterionSummary["evidence"]>,
): string {
  const found = events.findLast((event) => {
    if (event.type !== "proof.evidence.collected") return false;
    const payload = fieldsOf(event.payload);
    return (
      event.stage === evidence.stage &&
      payload["criterion"] === evidence.criterion &&
      payload["planDigest"] === evidence.planDigest &&
      payload["visit"] === evidence.visit &&
      payload["attempt"] === evidence.attempt
    );
  });
  return found?.id ?? "";
}

/** The runs of an evidence, each with where its output is read. */
function runViews(runs: unknown, event: string): ProofRunView[] {
  const out: ProofRunView[] = [];
  for (const [index, item] of listOf(runs).entries()) {
    const run = mappingOf(item);
    if (run === undefined) continue;
    out.push({
      label: textOf(run["label"]) ?? "",
      command: textOf(run["command"]) ?? "",
      commit: textOf(run["commit"]) ?? "",
      exitCode: finiteOf(run["exitCode"]) ?? null,
      timedOut: flagOf(run["timedOut"]) ?? false,
      durationMs: finiteOf(run["durationMs"]) ?? 0,
      output: { event, path: `payload.runs.${index}.output` },
    });
  }
  return out;
}

/** The files of an evidence as the log names them; the blob that holds each is not named. */
function fileViews(files: unknown): ProofFileView[] {
  const out: ProofFileView[] = [];
  for (const item of listOf(files)) {
    const file = mappingOf(item);
    const path = textOf(file?.["path"]);
    if (file === undefined || path === undefined) continue;
    const view: ProofFileView = {
      path,
      mediaType: textOf(file["mediaType"]) ?? "application/octet-stream",
      size: finiteOf(file["size"]) ?? 0,
    };
    const viewport = fieldsOf(file["viewport"]);
    const width = finiteOf(viewport["width"]);
    const height = finiteOf(viewport["height"]);
    if (width !== undefined && height !== undefined)
      view.viewport = { width, height };
    out.push(view);
  }
  return out;
}

function tamperOf(
  summary: ProofSummary,
  criterion: string,
): CriterionProofView["tamper"] {
  const out: CriterionProofView["tamper"] = [];
  for (const flag of summary.tamper) {
    const fields = fieldsOf(flag);
    const file = textOf(fields["file"]);
    const change = TamperChange.safeParse(fields["change"]);
    if (
      fields["criterion"] === criterion &&
      file !== undefined &&
      change.success
    )
      out.push({ file, change: change.data });
  }
  return out;
}

/** The proof of one criterion of the summary. The summary casts its payloads, so each field is read again. */
function proofView(
  summary: ProofSummary,
  criterion: CriterionSummary,
  events: readonly VisitEvent[],
): CriterionProofView {
  const status = ProofStatus.safeParse(criterion.status);
  const view: CriterionProofView = {
    type: textOf(criterion.type) ?? null,
    status: status.success ? status.data : "unproven",
    reason: textOf(criterion.reason) ?? "",
    runs: [],
    files: [],
    tamper: tamperOf(summary, criterion.id),
  };
  if (criterion.evidence === undefined) return view;
  const evidence = fieldsOf(criterion.evidence);
  for (const key of ["repository", "baseCommit", "headCommit"] as const)
    setIf(view, key, textOf(evidence[key]));
  view.runs = runViews(
    evidence["runs"],
    evidenceEvent(events, criterion.evidence),
  );
  view.files = fileViews(evidence["files"]);
  return view;
}

function planView(plan: NonNullable<ProofSummary["plan"]>): EvidencePlanView {
  const view: EvidencePlanView = {
    digest: textOf(plan.digest) ?? "",
    stage: plan.stage,
    gate: textOf(plan.gate) ?? "",
    approved: plan.approved,
  };
  setIf(view, "approvedBy", textOf(plan.approvedBy));
  return view;
}

/** What the task's record gives the evidence: its criteria in force and its recorded decisions. */
export interface EvidenceRecord {
  /** The criteria in force; absent for a task without any. */
  criteria?: readonly { id: string; text: string }[];
  /** Whether an answer at a gate, or a proposal, put them in force. */
  changed: boolean;
  decisions?: readonly EvidenceDecisionView[];
  change?: CriteriaChangeView;
  proposal?: CriteriaProposalView;
  history?: readonly CriterionHistoryView[];
}

/** The criteria the answer lists, and where they are from: the record's, else the plan's. */
function criteriaOf(
  record: EvidenceRecord,
  summary: ProofSummary,
): Pick<TaskEvidenceResponse, "criteriaFrom"> & {
  listed: readonly { id: string; text: string }[];
} {
  if (record.criteria !== undefined && record.criteria.length > 0)
    return {
      listed: record.criteria,
      criteriaFrom: record.changed ? "answer" : "request",
    };
  if (summary.plan !== null && summary.criteria.length > 0)
    return { listed: summary.criteria, criteriaFrom: "plan" };
  return { listed: [], criteriaFrom: "none" };
}

/**
 * The evidence of a task from its record and its events of `EVIDENCE_EVENT_TYPES`, in log order.
 * Pure: no store and no clock.
 */
export function evidenceOf(
  record: EvidenceRecord,
  events: readonly VisitEvent[],
): TaskEvidenceResponse {
  const summary = proofSummary(events.map(loose));
  const review = lastReview(events);
  const { listed, criteriaFrom } = criteriaOf(record, summary);
  const criteria = listed.map((criterion) => {
    const view: EvidenceCriterionView = {
      id: criterion.id,
      text: criterion.text,
    };
    const answer =
      review === undefined || review.criteriaReplaced
        ? undefined
        : review.answers.find((one) => one.id === criterion.id);
    if (answer !== undefined) {
      const answered: CriterionReviewView = {
        met: answer.met,
        evidence: answer.evidence,
      };
      setIf(answered, "places", answer.places);
      setIf(answered, "shown", answer.shown);
      view.review = answered;
    }
    const proven = summary.criteria.find((one) => one.id === criterion.id);
    if (summary.plan !== null && proven !== undefined)
      view.proof = proofView(summary, proven, events);
    return view;
  });
  const answer: TaskEvidenceResponse = {
    criteria,
    criteriaFrom,
    plan: summary.plan === null ? null : planView(summary.plan),
    notProven: [...summary.notProven],
    // The condition of the sheet route (`inbox.ts`): a proof plan a person approved.
    sheet: summary.plan?.approved === true,
    decisions: [...(record.decisions ?? [])],
    history: [...(record.history ?? [])],
  };
  setIf(answer, "change", record.change);
  setIf(answer, "proposal", record.proposal);
  setIf(answer, "review", review?.view);
  return answer;
}

/** One recorded decision, field by field. */
function decisionView(decision: EvidenceDecisionView): EvidenceDecisionView {
  const view: EvidenceDecisionView = {
    id: decision.id,
    unclear: decision.unclear,
    chosen: decision.chosen,
    alternative: decision.alternative,
    stage: decision.stage,
    visit: decision.visit,
  };
  for (const key of [
    "where",
    "changes",
    "at",
    "worker",
    "model",
    "changedBy",
  ] as const)
    setIf(view, key, decision[key]);
  if (decision.namedIn !== undefined) view.namedIn = [...decision.namedIn];
  return view;
}

/** The criteria's own story of the task's record, field by field. */
export function criteriaStory(
  detail: Pick<
    TaskDetail,
    "criteriaChange" | "criteriaProposal" | "criteriaHistory"
  >,
  record: EvidenceRecord,
): void {
  const { criteriaChange: change, criteriaProposal: offer } = detail;
  if (change !== undefined) {
    const view: CriteriaChangeView = { by: change.by };
    for (const key of ["gate", "at", "proposedBy"] as const)
      setIf(view, key, change[key]);
    record.change = view;
  }
  if (offer !== undefined) {
    const view: CriteriaProposalView = {
      criteria: offer.criteria.map(({ id, text }) => ({ id, text })),
      by: offer.by,
      waiting: offer.waiting,
    };
    for (const key of ["stage", "at", "gate", "problem"] as const)
      setIf(view, key, offer[key]);
    record.proposal = view;
  }
  record.history = (detail.criteriaHistory ?? []).map((one) => ({
    id: one.id,
    text: one.text,
    removed: one.removed,
    steps: one.steps.map((step) => {
      const view: CriterionHistoryView["steps"][number] = { what: step.what };
      for (const key of ["text", "at", "by", "gate"] as const)
        setIf(view, key, step[key]);
      return view;
    }),
  }));
}

async function taskEvidence(
  ctx: UiContext,
  taskId: string,
): Promise<TaskEvidenceResponse> {
  const { store, task } = findTask(ctx, taskId);
  const plain = getTask(ctx.home, task.id, {
    transcriptCost: false,
    reportedEffort: false,
    now: ctx.now(),
  });
  const detail = await withTaskDecisions(ctx.home, plain);
  const events: VisitEvent[] = [];
  const rows = store.rawTaskEvents(task.id, { types: EVIDENCE_EVENT_TYPES });
  for (const row of rows) {
    const event = readEventBody(row.body);
    if (event !== undefined) events.push(event);
  }
  const record: EvidenceRecord = {
    changed: detail.criteriaChange !== undefined,
  };
  if (detail.criteria !== undefined)
    record.criteria = detail.criteria.map(({ id, text }) => ({ id, text }));
  if (detail.decisions !== undefined)
    record.decisions = detail.decisions.map(decisionView);
  criteriaStory(detail, record);
  return evidenceOf(record, events);
}

function verify(ctx: UiContext, taskId: string): TaskVerifyResponse {
  const { store, task } = findTask(ctx, taskId);
  const result = verifyTaskState(store, task.id);
  return {
    checkedAt: ctx.nowIso(),
    events: result.events,
    consistent: result.consistent,
    differences: result.differences.map(
      ({ kind, message }): VerifyDifferenceView => ({ kind, message }),
    ),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/evidence$/,
    handle: ({ ctx, params }) => taskEvidence(ctx, params["task"] ?? ""),
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/verify$/,
    handle: ({ ctx, params }) => verify(ctx, params["task"] ?? ""),
  },
];
