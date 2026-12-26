/**
 * The proposals that are tasks (docs/improve.md), for the Self-improvement page: a row of the list
 * for each, and `GET /api/improve/change/<task>?factory=<id>`, one in full. Read from the log
 * (`src/improve/change-proposals.ts`); writes nothing.
 */
import {
  changeProposal,
  type ChangeProposal,
  type ProposalAnswer,
} from "../../../improve/change-proposals.js";
import { labelsOf } from "../../../deliver/state.js";
import { shownChange } from "../../../improve/hidden-grades.js";
import { GradeVeil, registeredScorers } from "../../../measure/veil.js";
import type { TaskRecord } from "../../../exec/store.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { CostView, ImproveProposalRowView } from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { HttpError } from "../http.js";
import { startOf } from "./overview.js";
import type {
  ImproveAnswerView,
  ImproveCaseView,
  ImproveChangeResponse,
  ImproveTaskView,
} from "./improve-change-types.js";

/** `$0.0463`, `≥ $0.0463` when a turn reported none, or `not reported`. */
function costText({ usd, notReported, estimated }: CostView): string {
  if (usd === null) return "not reported";
  return `${notReported + estimated > 0 ? "≥ " : ""}$${usd.toFixed(4)}`;
}

function taskView(
  ctx: UiContext,
  entry: RegisteredFactory,
  task: TaskRecord,
): ImproveTaskView {
  const facts = ctx.index(entry).task(task.id);
  const view: ImproveTaskView = {
    id: task.id,
    title: titleOf(task.request),
    ...labelsOf(facts),
    status: task.status,
    createdAt: new Date(task.createdAt).toISOString(),
  };
  if (facts.stage !== undefined) view.stage = facts.stage;
  return view;
}

/** A proposal that is a task, as a row of the list. */
export function changeRow(
  ctx: UiContext,
  entry: RegisteredFactory,
  proposal: ChangeProposal,
): ImproveProposalRowView {
  const { asked, change, id, state, createdAt } = proposal;
  const last = proposal.versions.at(-1);
  const row: ImproveProposalRowView = {
    id,
    state,
    pattern: { id: asked.group, label: asked.problem },
    createdAt,
    where: { kind: "none" },
    cost: costText(ctx.index(entry).task(id).cost),
    summary: last?.title ?? "",
    evidence: {
      signals: asked.evidence.length,
      tasks: new Set(asked.cases.map(({ task }) => task)).size,
    },
    change: {},
  };
  if (last !== undefined) row.change = { kind: last.kind };
  if (change !== undefined)
    row.change = { ...row.change, task: taskView(ctx, entry, change.task) };
  return row;
}

function answerView(answer: ProposalAnswer): ImproveAnswerView {
  const { at, by, channel, choice = "", text, actor } = answer;
  const view: ImproveAnswerView = {
    at,
    by: actor?.name ?? by,
    channel,
    choice,
  };
  if (text !== undefined) view.text = text;
  return view;
}

function casesOf(ctx: UiContext, entry: RegisteredFactory, p: ChangeProposal) {
  const store = ctx.home.store(entry);
  const index = ctx.index(entry);
  const shown = new Set(p.versions.at(-1)?.cases);
  return p.asked.cases.map((one): ImproveCaseView => {
    const view: ImproveCaseView = {
      eventId: one.event,
      taskId: one.task,
      what: one.what,
      shows: shown.has(one.event),
    };
    const request = store.getTask(one.task)?.request;
    return request === undefined
      ? view
      : { ...view, title: titleOf(request), ...labelsOf(index.task(one.task)) };
  });
}

/** One proposal that is a task; 404 for a task that is none. */
export function improveChange(
  ctx: UiContext,
  entry: RegisteredFactory,
  id: string,
): ImproveChangeResponse {
  const store = ctx.home.tryStore(entry);
  const proposal = store === undefined ? undefined : changeProposal(store, id);
  if (store === undefined || proposal === undefined)
    throw new HttpError(404, "no such proposal");
  const shown = shownChange(
    proposal,
    new GradeVeil(
      store,
      registeredScorers(entry, ctx.home.env),
      () => ctx.scores(entry).scorers,
    ),
  );
  const { asked, approved, change, gateId } = proposal;
  const response: ImproveChangeResponse = {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
    proposal: changeRow(ctx, entry, proposal),
    problem: asked.problem,
    by: asked.actor?.name ?? asked.by,
    channel: asked.channel,
    interactive: asked.interactive === true,
    task: taskView(ctx, entry, proposal.task),
    versions: proposal.versions.map(({ cases: _cases, visit: _, ...v }) => v),
    answers: proposal.answers.map(answerView),
    cases: casesOf(ctx, entry, shown),
    hiddenSignals: shown.hiddenSignals,
  };
  const facts = ctx.index(entry).task(id);
  const { trigger } = facts;
  const startedBy = startOf(facts);
  if (startedBy !== undefined) response.startedBy = startedBy;
  if (trigger !== undefined) response.automation = trigger.automation;
  if (gateId !== undefined) response.gateId = gateId;
  if (approved !== undefined)
    response.approved = {
      at: approved.at,
      request: approved.request,
      changed: approved.changed,
    };
  if (change !== undefined) {
    response.change = taskView(ctx, entry, change.task);
    if (change.gate !== undefined) response.change.gateId = change.gate.id;
  }
  return response;
}
