/**
 * `GET /api/task/<id>/course`: what each visit of a task's stages did, folded from its events in
 * log order (`course-types.ts`): a delivery with its syncs, its push and its pull request, a
 * review with its tier, its reviewer and its findings, a command with its runs and what it waits
 * for.
 *
 * Read by type, as the stage visits of the task's header are, so a long task costs no more than
 * these events. An event belongs to the newest visit of the stage it names: a stage's own count
 * of visits starts again when its scope is entered again, so the stage and that count do not name
 * one visit.
 */
import { z } from "zod";
import type { VisitEvent } from "../../../numbers/index.js";
import {
  fieldsOf,
  finiteOf,
  flagOf,
  mappingOf,
  textOf,
  type PayloadFields,
} from "../../../numbers/payload.js";
import { criterionProof } from "../../../review/places.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import type { Route } from "../routes.js";
import type {
  CourseCommandRunView,
  CourseCommandView,
  CourseDeliveryView,
  CourseFindingView,
  CoursePullRequestView,
  CourseReviewView,
  CourseSyncView,
  CourseVisitView,
  TaskCourseResponse,
} from "./course-types.js";
import { listOf, setIf, textsOf } from "./lenient-fields.js";
import { findTask } from "./task.js";

/** Event types `foldCourse` reads: the route fetches only these. */
const COURSE_EVENT_TYPES: readonly string[] = [
  "stage.started",
  "deliver.started",
  "deliver.synced",
  "deliver.pushed",
  "deliver.pull_request",
  "deliver.failed",
  "deliver.stack_linked",
  "deliver.stack_failed",
  "deliver.artifact_published",
  "deliver.artifact_skipped",
  "risk.computed",
  "review.assigned",
  "review.skipped",
  "review.posted",
  "review.post_failed",
  "output.accepted",
  "command.started",
  "command.ended",
  "command.retry_scheduled",
];

/** Most files of a sync that are listed; the count says how many there were. */
const MAX_FILES = 50;

/**
 * Whether an event begins a visit: a `stage.started` that names its stage. The one rule every
 * reader that counts visits uses, so `n` is the same in each (`foldStageVisit` has it too).
 */
export function startsVisit(
  event: VisitEvent,
): event is VisitEvent & { stage: string } {
  return event.type === "stage.started" && event.stage !== undefined;
}

type Fold<View> = (
  view: View,
  event: VisitEvent,
  payload: PayloadFields,
) => void;

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

const SyncOutcome = z.enum([
  "current",
  "merged",
  "conflict",
  "refused",
  "blocked",
  "failed",
]);
const PullRequestAction = z.enum(["opened", "updated"]);

/** One look at the target branch; none when the event names no outcome this version knows. */
function syncView(
  event: VisitEvent,
  payload: PayloadFields,
): CourseSyncView | undefined {
  const outcome = SyncOutcome.safeParse(payload["outcome"]);
  if (!outcome.success) return undefined;
  const conflicts = textsOf(payload["conflicts"]);
  const sync: CourseSyncView = {
    at: event.time,
    outcome: outcome.data,
    conflicts: conflicts.slice(0, MAX_FILES),
    conflictCount: finiteOf(payload["conflictCount"]) ?? conflicts.length,
    // The event counts the files only when it lists fewer than there were.
    overlapCount:
      finiteOf(payload["overlapCount"]) ?? listOf(payload["overlap"]).length,
  };
  for (const key of ["base", "head", "target", "merged", "reason"] as const)
    setIf(sync, key, textOf(payload[key]));
  setIf(sync, "durationMs", finiteOf(payload["durationMs"]));
  return sync;
}

function pullRequestView(
  event: VisitEvent,
  payload: PayloadFields,
): CoursePullRequestView | undefined {
  const action = PullRequestAction.safeParse(payload["action"]);
  const url = textOf(payload["url"]);
  const number = finiteOf(payload["number"]);
  if (!action.success || url === undefined || number === undefined)
    return undefined;
  const view: CoursePullRequestView = {
    at: event.time,
    action: action.data,
    url,
    number,
    base: textOf(payload["base"]) ?? "",
    head: textOf(payload["head"]) ?? "",
    draft: flagOf(payload["draft"]) ?? false,
  };
  setIf(view, "commit", textOf(payload["commit"]));
  return view;
}

/** A delivery that could not be finished, or a stack that could not be made. */
const foldDeliveryFailed: Fold<CourseDeliveryView> = (
  delivery,
  event,
  payload,
) => {
  delivery.failed = {
    at: event.time,
    cause: textOf(payload["cause"]) ?? "unknown",
    reason: textOf(payload["reason"]) ?? "",
  };
};

/** One document of the pull request: published, or not and why. */
function foldArtifact(published: boolean): Fold<CourseDeliveryView> {
  return (delivery, _event, payload) => {
    const artifact: CourseDeliveryView["artifacts"][number] = {
      name: textOf(payload["name"]) ?? "",
      kind: textOf(payload["kind"]) ?? "",
      published,
    };
    setIf(artifact, "reason", textOf(payload["reason"]));
    delivery.artifacts.push(artifact);
  };
}

const DELIVERY = new Map<string, Fold<CourseDeliveryView>>([
  [
    "deliver.started",
    (delivery, _event, payload) => {
      for (const key of ["repository", "branch", "base"] as const)
        setIf(delivery, key, textOf(payload[key]));
      // A new attempt of the visit: what the last one failed on is no longer how it stands.
      delete delivery.failed;
    },
  ],
  [
    "deliver.synced",
    (delivery, event, payload) => {
      const sync = syncView(event, payload);
      if (sync !== undefined) delivery.syncs.push(sync);
    },
  ],
  [
    "deliver.pushed",
    (delivery, event, payload) => {
      const branch = textOf(payload["branch"]);
      const commit = textOf(payload["commit"]);
      if (branch !== undefined && commit !== undefined)
        delivery.pushed = { at: event.time, branch, commit };
    },
  ],
  [
    "deliver.pull_request",
    (delivery, event, payload) => {
      setIf(delivery, "pullRequest", pullRequestView(event, payload));
    },
  ],
  ["deliver.failed", foldDeliveryFailed],
  ["deliver.stack_failed", foldDeliveryFailed],
  [
    "deliver.stack_linked",
    (delivery, _event, payload) => {
      delivery.stack = textsOf(payload["urls"]);
    },
  ],
  ["deliver.artifact_published", foldArtifact(true)],
  ["deliver.artifact_skipped", foldArtifact(false)],
]);

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

const Verdict = z.enum(["approved", "changes_requested"]);

/** The verdict of a review stage's accepted outputs; none for the outputs of any other stage. */
export function reviewVerdict(
  outputs: PayloadFields,
): "approved" | "changes_requested" | undefined {
  const verdict = Verdict.safeParse(outputs["verdict"]);
  return verdict.success ? verdict.data : undefined;
}

/**
 * What a review answered per criterion. A review from before reviews answered per criterion has
 * none, and an answer without an id or without `met` is left out.
 */
export function criterionAnswers(
  outputs: PayloadFields,
): CourseReviewView["criteria"] {
  const out: CourseReviewView["criteria"] = [];
  for (const item of listOf(outputs["criteria"])) {
    const answer = fieldsOf(item);
    const id = textOf(answer["id"]);
    const met = flagOf(answer["met"]);
    if (id === undefined || met === undefined) continue;
    out.push({
      id,
      met,
      evidence: textOf(answer["evidence"]) ?? "",
      ...criterionProof({
        met,
        places: answer["places"],
        shown: answer["shown"],
      }),
    });
  }
  return out;
}

/** The findings of a review stage's accepted outputs, as every reader of them takes them. */
export function reviewFindings(outputs: PayloadFields): CourseFindingView[] {
  const out: CourseFindingView[] = [];
  for (const item of listOf(outputs["findings"])) {
    const fields = mappingOf(item);
    if (fields === undefined) continue;
    const finding: CourseFindingView = {
      file: textOf(fields["file"]) ?? "",
      line: finiteOf(fields["line"]) ?? 0,
      severity: textOf(fields["severity"]) ?? "",
      description: textOf(fields["description"]) ?? "",
    };
    setIf(finding, "blocks", textOf(fields["blocks"]));
    setIf(finding, "category", textOf(fields["category"]));
    out.push(finding);
  }
  return out;
}

/** The reviewer a `review.assigned` names; none without an adapter and a model. */
function reviewerOf(payload: PayloadFields): CourseReviewView["reviewer"] {
  const adapter = textOf(payload["adapter"]);
  const model = textOf(payload["model"]);
  if (adapter === undefined || model === undefined) return undefined;
  const reviewer: NonNullable<CourseReviewView["reviewer"]> = {
    adapter,
    model,
  };
  setIf(reviewer, "role", textOf(payload["role"]));
  setIf(reviewer, "independence", textOf(payload["independence"]));
  setIf(reviewer, "escalated", flagOf(payload["escalated"]));
  return reviewer;
}

const REVIEW = new Map<string, Fold<CourseReviewView>>([
  [
    "risk.computed",
    (review, _event, payload) => {
      setIf(review, "tier", textOf(payload["tier"]));
      review.tierReasons = textsOf(payload["reasons"]);
    },
  ],
  [
    "review.assigned",
    (review, _event, payload) => {
      setIf(review, "reviewer", reviewerOf(payload));
    },
  ],
  [
    "review.skipped",
    (review, _event, payload) => {
      review.skipped =
        textOf(payload["reason"]) ?? "the review policy skipped the review";
      if (review.tier === undefined)
        setIf(review, "tier", textOf(payload["tier"]));
    },
  ],
  [
    "output.accepted",
    (review, _event, payload) => {
      const outputs = fieldsOf(payload["outputs"]);
      // The last accepted result of a visit is the one the task went on with.
      setIf(review, "verdict", reviewVerdict(outputs));
      if (outputs["verdictCorrected"] === true) review.corrected = true;
      else delete review.corrected;
      review.criteria = criterionAnswers(outputs);
      review.findings = reviewFindings(outputs);
    },
  ],
  [
    "review.posted",
    (review, _event, payload) => {
      const url = textOf(payload["url"]);
      const sent = textOf(payload["event"]);
      if (url === undefined || sent === undefined) return;
      review.posted = {
        url,
        event: sent,
        comments: finiteOf(payload["comments"]) ?? 0,
        inBody: finiteOf(payload["inBody"]) ?? 0,
      };
      delete review.postFailed;
    },
  ],
  [
    "review.post_failed",
    (review, _event, payload) => {
      review.postFailed = {
        cause: textOf(payload["cause"]) ?? "unknown",
        reason: textOf(payload["reason"]) ?? "",
      };
    },
  ],
]);

/** Whether an event is of a review: every type above, but an accepted output only with a verdict. */
function ofReview(event: VisitEvent, payload: PayloadFields): boolean {
  if (event.type !== "output.accepted") return true;
  return reviewVerdict(fieldsOf(payload["outputs"])) !== undefined;
}

/** The review of a visit; made, with its round, at the first event of it. */
function reviewOf(
  visits: readonly CourseVisitView[],
  visit: CourseVisitView,
): CourseReviewView {
  if (visit.review !== undefined) return visit.review;
  const earlier = visits.filter(
    (one) => one.stage === visit.stage && one.review !== undefined,
  );
  const review: CourseReviewView = {
    round: earlier.length + 1,
    tierReasons: [],
    criteria: [],
    findings: [],
  };
  visit.review = review;
  return review;
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

/** The run a `command.ended` ends: the one it numbers, else the last; made when the log has no start of it. */
function endedRun(
  command: CourseCommandView,
  event: VisitEvent,
  payload: PayloadFields,
): CourseCommandRunView {
  const number = finiteOf(payload["run"]);
  const known =
    number === undefined
      ? command.runs.at(-1)
      : command.runs.findLast((run) => run.run === number);
  if (known !== undefined) return known;
  const made: CourseCommandRunView = {
    run: number ?? command.runs.length + 1,
    startedAt: event.time,
  };
  command.runs.push(made);
  return made;
}

const COMMAND = new Map<string, Fold<CourseCommandView>>([
  [
    "command.started",
    (command, event, payload) => {
      command.command = textOf(payload["command"]) ?? command.command;
      command.runs.push({
        run: finiteOf(payload["run"]) ?? command.runs.length + 1,
        startedAt: event.time,
      });
      // The next run began: the visit no longer waits for it.
      delete command.wait;
    },
  ],
  [
    "command.ended",
    (command, event, payload) => {
      const run = endedRun(command, event, payload);
      run.endedAt = event.time;
      if (Object.hasOwn(payload, "exitCode"))
        run.exitCode = finiteOf(payload["exitCode"]) ?? null;
      setIf(run, "result", textOf(payload["result"]));
      setIf(run, "timedOut", flagOf(payload["timedOut"]));
      setIf(run, "durationMs", finiteOf(payload["durationMs"]));
      setIf(run, "reason", textOf(payload["reason"]));
      setIf(run, "event", event.id);
      if (run.result !== "retry") delete command.wait;
    },
  ],
  [
    "command.retry_scheduled",
    (command, event, payload) => {
      const wait: NonNullable<CourseCommandView["wait"]> = {
        at: event.time,
        intervalSeconds: finiteOf(payload["intervalSeconds"]) ?? 0,
        dueAt: textOf(payload["dueAt"]) ?? "",
        firstStartedAt: textOf(payload["firstStartedAt"]) ?? "",
      };
      setIf(wait, "maxRuns", finiteOf(payload["maxRuns"]));
      setIf(wait, "timeoutSeconds", finiteOf(payload["timeoutSeconds"]));
      setIf(wait, "note", textOf(payload["note"]));
      command.wait = wait;
    },
  ],
]);

// ---------------------------------------------------------------------------
// The fold
// ---------------------------------------------------------------------------

/**
 * Folds one event into `visits` (mutates it). Events must come in log order, each with its
 * sequence number; events of other types, and events of a stage that has no visit yet, are
 * skipped.
 */
export function foldCourse(
  visits: CourseVisitView[],
  event: VisitEvent,
  seq: number,
): void {
  const payload = fieldsOf(event.payload);
  if (event.type === "stage.started") {
    if (startsVisit(event))
      visits.push({
        n: visits.length + 1,
        stage: event.stage,
        visit: finiteOf(payload["visit"]) ?? 1,
        seq,
        startedAt: event.time,
      });
    return;
  }
  const visit = visits.findLast((one) => one.stage === event.stage);
  if (visit === undefined) return;
  const delivery = DELIVERY.get(event.type);
  const command = COMMAND.get(event.type);
  const review = REVIEW.get(event.type);
  if (delivery !== undefined) {
    visit.delivery ??= { syncs: [], artifacts: [] };
    delivery(visit.delivery, event, payload);
  } else if (command !== undefined) {
    visit.command ??= { command: "", runs: [] };
    command(visit.command, event, payload);
  } else if (review !== undefined && ofReview(event, payload)) {
    review(reviewOf(visits, visit), event, payload);
  }
}

function course(ctx: UiContext, taskId: string): TaskCourseResponse {
  const { store, task } = findTask(ctx, taskId);
  const visits: CourseVisitView[] = [];
  const rows = store.rawTaskEvents(task.id, { types: COURSE_EVENT_TYPES });
  for (const row of rows) {
    const event = readEventBody(row.body);
    if (event !== undefined) foldCourse(visits, event, row.seq);
  }
  return { visits };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/course$/,
    handle: ({ ctx, params }) => course(ctx, params["task"] ?? ""),
  },
];
