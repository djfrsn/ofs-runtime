import { z } from "zod";
import type { JsonObject } from "../model/types.js";
import type { OfsEvent, TextRef, WorkspacePreparedPayload } from "./events.js";
import { actorSuffix } from "./actor.js";
import { doneByText } from "./answerer.js";
import { describeDeliverEvent } from "../deliver/log-text.js";
import {
  describeEdgeChoice,
  insteadText,
  towardText,
  visitText,
} from "./edge-log.js";
import { effortText } from "./effort.js";
import { describeAutonomyEvent } from "../autonomy/text.js";
import { describeFindingsEvent } from "./findings.js";
import { describeGateEvent } from "./gate-log.js";
import { describeGateNoteEvent } from "./gate-note.js";
import { describeHoldEvent } from "./hold-log.js";
import { describeRenameEvent, startNameText } from "./rename-log.js";
import { describePostReviewEvent } from "../review/post-log.js";
import { causedByText, describeInterventionEvent } from "./intervened.js";
import { describeMessageEvent } from "./message-log.js";
import { describePermissionEvent } from "./refusals.js";
import { nearMatchLogText, resolvedLogText } from "./resolution.js";
import { answerSource, runsToText } from "./run-to.js";
import { describeStepEvent, quote, stepDurationSuffix } from "./finally-log.js";
import type { Store } from "./store.js";
import { describeSessionConfigured, turnLineSuffix } from "./turn-cost.js";

/** Reading and rendering the event log. No CLI dependencies: `ofs log` wraps these. */

/** Every event of a task, in log order. */
export function readTaskLog(store: Store, taskId: string): OfsEvent[] {
  return store.events(taskId);
}

/** JSON Lines: one event per line, exactly as stored. */
export function renderLogJsonl(events: readonly OfsEvent[]): string {
  return (
    events.map((e) => JSON.stringify(e)).join("\n") +
    (events.length ? "\n" : "")
  );
}

export interface TextLogOptions {
  /**
   * Deterministic output for snapshots and diffs: no times, sequence numbers or ids, and only
   * the events that describe the work (runner, error and checkpoint events are left out).
   */
  deterministic?: boolean;
}

/**
 * Bookkeeping, not work: left out of a deterministic trace. A crash leaves a `turn.started`
 * without its `turn.completed`, so a trace that held it would differ after a crash.
 */
const RUNTIME_ONLY = new Set([
  "runner.started",
  "runner.stopped",
  "error",
  "work.stopped",
  "step.committed",
  "visit.counted",
  "turn.started",
  "session.configured",
  "turn.corrected",
  "slot.waited",
]);

/** Human-readable rendering, one line per event, indented by scope depth. */
export function renderLogText(
  events: readonly OfsEvent[],
  options: TextLogOptions = {},
): string {
  const lines: string[] = [];
  let depth = 0;
  for (const event of events) {
    if (event.type === "scope.left") depth = Math.max(0, depth - 1);
    if (options.deterministic && RUNTIME_ONLY.has(event.type)) continue;
    // The second argument is the prefix of a session key that names its task.
    const text = describe(event, `${event.taskId}:`);
    if (text === undefined) continue;
    const prefix = options.deterministic ? "" : `${event.time} #${event.seq} `;
    const cost = options.deterministic
      ? ""
      : `${stepDurationSuffix(event)}${turnLineSuffix(event)}${"actor" in event.payload ? actorSuffix(event.payload) : ""}`; // decision 363
    lines.push(`${prefix}${"  ".repeat(depth)}${text}${cost}`);
    if (event.type === "scope.entered") depth += 1;
  }
  return lines.join("\n") + (lines.length ? "\n" : "");
}

/** The deterministic trace of a task: `renderLogText(events, { deterministic: true })`. */
export function renderTrace(events: readonly OfsEvent[]): string {
  return renderLogText(events, { deterministic: true });
}

function textOf(ref: TextRef): string {
  return ref.text ?? ref.excerpt?.head ?? "";
}

/** What every line of the text log names besides the event: its stage, worker and task. */
interface EventLabels {
  stage: string;
  worker: string;
  /** The task's prefix of a session key (`<taskId>:`), left out of session names. */
  taskPrefix: string;
}

function describe(e: OfsEvent, taskPrefix: string): string | undefined {
  const labels: EventLabels = {
    stage: e.stage ?? "?",
    worker: e.worker ?? "?",
    taskPrefix,
  };
  for (const describeFamily of DESCRIBERS) {
    const text = describeFamily(e, labels);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** Why work in flight was stopped (`work.stopped`). */
const STOPPED_FOR = {
  cancelled: "the task was cancelled",
  quit: "the runner was told to quit",
};

/** A task's own events, its runners and errors. */
function describeTaskEvent(
  e: OfsEvent,
  _labels: EventLabels,
): string | undefined {
  switch (e.type) {
    case "task.created":
      return `task created: ${quote(e.payload.request)}${startNameText(e.payload)}${e.payload.entryStage ? ` (entry stage ${e.payload.entryStage})` : ""}${e.payload.effort ? ` (effort ${effortText(e.payload.effort)})` : ""}${causedByText(e.payload)}`;
    case "task.completed":
      return `task completed`;
    case "task.failed":
      return `task failed: ${e.payload.reason}`;
    case "task.cancelled":
      return `task cancelled by ${doneByText(e.payload)} via ${e.payload.channel}: ${quote(e.payload.reason)}`;
    case "task.retried":
      return `task retried by ${doneByText(e.payload)} via ${e.payload.channel}${e.payload.note ? `: ${quote(e.payload.note)}` : ""}`;
    case "task.override":
      return `task overridden by ${e.payload.by} via ${e.payload.channel}: ${quote(e.payload.text)}`;
    case "runner.started":
      return `runner started${e.payload.takeover ? " (took over a stale lease)" : ""}`;
    case "runner.stopped":
      return `runner stopped (${e.payload.status})`;
    case "error":
      return `error during ${e.payload.during}: ${e.payload.message}`;
    case "work.stopped":
      return `${e.payload.during} stopped: ${STOPPED_FOR[e.payload.reason]}`;
    default:
      return undefined;
  }
}

/** Scopes, visits, stages and the commits of their work. */
function describeScopeEvent(
  e: OfsEvent,
  labels: EventLabels,
): string | undefined {
  const { stage, worker } = labels;
  switch (e.type) {
    case "scope.entered":
      return `scope ${e.payload.scope} entered (worker ${worker})`;
    case "scope.left":
      return `scope ${e.payload.scope} left at ${e.payload.endedAt}`;
    case "visit.counted":
      return `visit ${stage} #${e.payload.visit} of ${e.payload.maxVisits}${visitText(e.payload)}`;
    case "visit.limit":
      return `visit limit: ${stage} would be visit ${e.payload.visit} of ${e.payload.maxVisits}${towardText(e.payload)}`;
    case "stage.started": {
      const how = e.payload.mode === "inline" ? "inline" : "child run";
      const session = e.payload.session === "fresh" ? ", fresh session" : "";
      return `stage ${stage} started (visit ${e.payload.visit}, ${how}, worker ${worker}${session})`;
    }
    case "stage.ended":
      return `stage ${stage} ended (visit ${e.payload.visit})`;
    case "workspace.prepared":
      return describePrepared(e.payload);
    case "workspace.committed": {
      const n = e.payload.pathCount;
      return `committed ${n} file${n === 1 ? "" : "s"} in ${e.payload.repository} as ${e.payload.commit.slice(0, 12)}`;
    }
    case "workspace.lock_removed":
      return `git lock removed: ${e.payload.file} (${e.payload.reason})`;
    default:
      return undefined;
  }
}

/** The worktrees and bases of `workspace.prepared`. */
function describePrepared(p: WorkspacePreparedPayload): string {
  const where = p.repos.map(
    (r) => `${r.repository} at ${r.baseCommit.slice(0, 12)}`,
  );
  if (where.length === 0 && p.baseCommit !== null)
    where.push(`base ${p.baseCommit.slice(0, 12)}`);
  const from =
    p.from === "stage.started" ? " (from the first stage start)" : "";
  return `workspace prepared: ${where.length > 0 ? where.join(", ") : "a plain folder"}${from}`;
}

/** Edges and agent sessions. */
function describeEdgeEvent(
  e: OfsEvent,
  labels: EventLabels,
): string | undefined {
  const { worker, taskPrefix } = labels;
  switch (e.type) {
    case "edge.chosen": {
      const by = describeEdgeChoice(e.payload, worker);
      return `edge ${e.payload.from} -> ${e.payload.to} (${by})${e.payload.kickback ? " [kickback]" : ""}${insteadText(e.payload)}`;
    }
    case "edge.rejected":
      return `edge answer rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`;
    case "session.started":
      return `session ${e.payload.sessionKey.replace(taskPrefix, "")} started${e.payload.replayed ? " (replayed)" : ""}`;
    case "session.resumed":
      return `session ${e.payload.sessionKey.replace(taskPrefix, "")} resumed`;
    default:
      return undefined;
  }
}

/** Agent turns. */
function describeTurnEvent(
  e: OfsEvent,
  labels: EventLabels,
): string | undefined {
  const { stage, worker } = labels;
  switch (e.type) {
    case "turn.started": {
      const about = e.payload.kind === "stage" ? ` ${stage}` : "";
      return `turn ${e.payload.kind}${about} started by ${worker}, attempt ${e.payload.attempt}${e.adapter ? ` (${e.adapter}/${e.model ?? "?"})` : ""}`;
    }
    case "turn.completed": {
      const about =
        e.payload.kind === "gate"
          ? ` ${e.payload.gate ?? "?"}`
          : e.payload.kind === "stage"
            ? ` ${stage}`
            : "";
      const after = e.payload.afterGate
        ? ` after gate ${e.payload.afterGate}`
        : "";
      return `turn ${e.payload.kind}${about} by ${worker}, attempt ${e.payload.attempt}${after}: ${quote(lastLine(textOf(e.payload.reply)), 120)}`;
    }
    case "turn.corrected":
      return `turn #${e.payload.seq} corrected: it ran on ${e.payload.model}, known from ${quote(e.payload.source)}`;
    case "turn.changes_undone": {
      const files = e.payload.trees.flatMap((t) => t.files).join(", ");
      return `changes undone: turn ${e.payload.kind} by ${worker} may not change files (${files || "HEAD moved"}); worktree put back${e.payload.interrupted ? " after the runtime stopped" : ""}`;
    }
    default:
      return undefined;
  }
}

/** Outputs and checks. */
function describeOutputEvent(
  e: OfsEvent,
  _labels: EventLabels,
): string | undefined {
  switch (e.type) {
    case "output.rejected":
      return `output rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`;
    case "output.accepted":
      return `outputs accepted (attempt ${e.payload.attempt}): ${JSON.stringify(e.payload.outputs)}`;
    case "check.ran":
      return `check ${e.payload.name}: ${e.payload.passed ? "passed" : e.payload.timedOut ? "timed out" : `failed (exit ${e.payload.exitCode ?? "none"})`}`;
    default:
      return undefined;
  }
}

/** The command of a command stage and the wait it asks for. */
function describeCommandEvent(
  e: OfsEvent,
  _labels: EventLabels,
): string | undefined {
  switch (e.type) {
    case "command.started":
      return `command started (${e.payload.shell}${e.payload.run === undefined ? "" : `, run ${e.payload.run}`}): ${quote(e.payload.command)}`;
    case "command.ended":
      return `command ended: ${e.payload.result}${e.payload.result === "success" ? "" : ` (exit ${e.payload.exitCode ?? "none"})`}`;
    // The due time itself is left out: a trace holds no times, and the interval says the same.
    case "command.retry_scheduled":
      return `command asks to run again in ${e.payload.intervalSeconds}s (run ${e.payload.run}${e.payload.maxRuns === undefined ? "" : ` of ${e.payload.maxRuns}`})${e.payload.note === undefined ? "" : `: ${quote(e.payload.note)}`}`;
    default:
      return undefined;
  }
}

/** What an answer says: its choice, its text and that it replaced the task's criteria. */
function answerParts(p: {
  choice?: string;
  text?: string;
  criteria?: readonly unknown[];
}): string {
  const parts: string[] = [];
  if (p.choice !== undefined) parts.push(`choice ${quote(p.choice)}`);
  if (p.text !== undefined) parts.push(`text ${quote(p.text)}`);
  if (p.criteria !== undefined)
    parts.push(`acceptance criteria replaced (${p.criteria.length})`);
  return parts.join(", ");
}

/** Answers to gates, given or refused. */
function describeAnswerEvent(
  e: OfsEvent,
  _labels: EventLabels,
): string | undefined {
  switch (e.type) {
    case "gate.answered": {
      const parts = answerParts(e.payload) + runsToText(e.payload.to);
      return `gate ${e.payload.gate} answered by ${answerSource(e.payload)} via ${e.payload.channel}: ${parts}`;
    }
    case "gate.answer_rejected": {
      const parts = answerParts(e.payload);
      return `gate ${e.payload.gate} answer refused (${parts || "empty"}) from ${answerSource(e.payload)} via ${e.payload.channel}: ${e.payload.reason}`;
    }
    default:
      return undefined;
  }
}

/** Scores and benchmarks. */
function describeMeasureEvent(
  e: OfsEvent,
  _labels: EventLabels,
): string | undefined {
  switch (e.type) {
    case "score.rejected":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: judge answer rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`;
    case "score.recorded":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: ${e.payload.label} (${e.payload.score}, ${e.payload.passed ? "pass" : "fail"}${e.payload.validated ? "" : ", unvalidated"})`;
    case "score.failed":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)} failed: ${e.payload.reason}`;
    case "bench.check.ran":
      return `benchmark check ${e.payload.name}: ${e.payload.passed ? "passed" : e.payload.timedOut ? "timed out" : `failed (exit ${e.payload.exitCode ?? "none"})`}`;
    case "bench.trial.ended":
      return `benchmark trial ${e.payload.configuration}/${e.payload.task}#${e.payload.trial}: ${e.payload.outcome}${e.payload.reason ? ` (${e.payload.reason})` : ""}`;
    default:
      return undefined;
  }
}

/** The review policy. */
function describeReviewEvent(
  e: OfsEvent,
  labels: EventLabels,
): string | undefined {
  const { stage } = labels;
  switch (e.type) {
    case "risk.computed":
      return `${stage}: risk ${e.payload.tier} (mechanical ${e.payload.mechanicalTier}, declared ${e.payload.declaredTier ?? "none"}, model ${e.payload.modelTier ?? "none"})`;
    case "review.assigned":
      return `${stage}: reviewer ${e.payload.adapter}/${e.payload.model} (${e.payload.independence} from ${e.payload.author} on ${e.payload.authorAdapter}/${e.payload.authorModel}${e.payload.escalated ? ", escalated" : ""}${e.payload.escalationMissing ? ", no escalation model set" : ""})`;
    case "review.skipped":
      return `${stage}: review skipped (${e.payload.reason})`;
    default:
      return undefined;
  }
}

/** Proof plans and evidence. */
function describeProofEvent(
  e: OfsEvent,
  _labels: EventLabels,
): string | undefined {
  switch (e.type) {
    case "proof.plan.recorded":
      return `proof plan recorded: ${e.payload.plan.criteria.length} criteria${e.payload.unproven.length ? `, unproven: ${e.payload.unproven.join(", ")}` : ""} (sha256 ${e.payload.planDigest.slice(0, 12)})`;
    case "proof.plan.approved":
      return `proof plan approved at gate ${e.payload.gate} (${e.payload.choice}) by ${e.payload.by}`;
    case "proof.agent_evidence.ignored":
      return `evidence from the agent ignored: ${e.payload.keys.join(", ")}`;
    case "proof.evidence.collected":
      return `proof ${e.payload.criterion}${e.payload.type ? ` (${e.payload.type})` : ""}: ${e.payload.status.replace("_", " ")}${e.payload.status === "failed" ? `: ${e.payload.reason}` : ""}`;
    case "proof.tamper.flagged":
      return `tamper flag: ${e.payload.criterion} test file ${e.payload.file} ${e.payload.change}`;
    default:
      return undefined;
  }
}

/** A task a person finished by hand, and a near match; `resolution.ts` has the sentences (335). */
function describeResolvedEvent(e: OfsEvent): string | undefined {
  if (e.type === "task.near_match") {
    const note = "note" in e.payload ? e.payload.note : undefined;
    return nearMatchLogText(
      e.payload,
      note === undefined ? "" : `: ${quote(note)}`,
    );
  }
  if (e.type !== "task.resolved") return undefined;
  return resolvedLogText(e.payload, quote(e.payload.note));
}

/** How long the task waited for a run slot. */
function describeSlotEvent(e: OfsEvent): string | undefined {
  if (e.type !== "slot.waited") return undefined;
  return `waited ${(e.payload.waitedMs / 1000).toFixed(1)}s for a run slot`;
}

/** The describers of the event families, tried in turn. */
const DESCRIBERS = [
  describeTaskEvent,
  describeRenameEvent,
  describeResolvedEvent,
  describeInterventionEvent,
  describeScopeEvent,
  describeEdgeEvent,
  describeTurnEvent,
  describePermissionEvent,
  describeOutputEvent,
  describeCommandEvent,
  describeFindingsEvent,
  describeStepEvent,
  describeGateEvent,
  describeAutonomyEvent,
  describeAnswerEvent,
  describeGateNoteEvent,
  describeHoldEvent,
  describeDeliverEvent,
  describeMeasureEvent,
  describeReviewEvent,
  describePostReviewEvent,
  describeProofEvent,
  describeSessionConfigured,
  describeMessageEvent,
  describeSlotEvent,
];

const targetText = (t: { kind: string; name?: string }): string =>
  t.name !== undefined ? `${t.kind} ${t.name}` : t.kind;

function lastLine(text: string): string {
  const lines = text.trim().split("\n");
  return lines.findLast((l) => !l.startsWith("```")) ?? "";
}

/** An event read back from its JSON text: the fields `normalizeEvents` rewrites. */
interface EventJson {
  type: string;
  payload: JsonObject;
  factoryId?: string;
}

const StoredEventFields = z.looseObject({
  type: z.string(),
  payload: z.record(z.string(), z.unknown()),
  factoryId: z.string().optional(),
});

/** Whether parsed JSON is an event (its payload values are JSON, as `JSON.parse` gave them). */
function isEventJson(value: unknown): value is EventJson {
  return StoredEventFields.safeParse(value).success;
}

/**
 * Replaces everything that differs between runs (ids, times, sequence numbers, durations, task
 * and gate ids anywhere in the event) with stable placeholders. For tests that compare logs.
 */
export function normalizeEvents(events: readonly OfsEvent[]): unknown[] {
  const replacements = new Map<string, string>();
  let tasks = 0;
  let gates = 0;
  let sessions = 0;
  for (const e of events) {
    if (!replacements.has(e.taskId)) replacements.set(e.taskId, `T${++tasks}`);
    if (e.type === "gate.opened" && !replacements.has(e.payload.gateId))
      replacements.set(e.payload.gateId, `G${++gates}`);
    if (
      (e.type === "session.started" || e.type === "session.resumed") &&
      e.payload.sessionId &&
      !replacements.has(e.payload.sessionId)
    ) {
      replacements.set(e.payload.sessionId, `S${++sessions}`);
    }
  }
  return events.map((e, i) => {
    const { id: _id, time: _time, seq: _seq, ...rest } = e;
    let json = JSON.stringify({ n: i + 1, ...rest });
    for (const [from, to] of replacements) json = json.split(from).join(to);
    const out: unknown = JSON.parse(json);
    if (!isEventJson(out)) return out;
    delete out.factoryId;
    if ("durationMs" in out.payload) out.payload["durationMs"] = 0;
    if (out.type === "runner.started" || out.type === "runner.stopped")
      out.payload["runner"] = "R";
    if (out.type === "runner.started" && out.payload["takeover"])
      out.payload["takeover"] = { previousRunner: "R" };
    return out;
  });
}
