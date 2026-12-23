/**
 * The inbox: `GET /api/inbox?answered=&offset=` (every open gate of every factory with what a
 * person needs to answer it, oldest first, and a page of answered gates, most recent first),
 * `GET /api/inbox/count` (open gates only, for the navigation), and
 * `GET /api/task/<id>/sheet` (the task's evidence sheet as its own HTML document).
 *
 * The sheet is the HTML `src/proof/sheet.ts` makes from the task's events. It is served under its
 * own Content-Security-Policy (`SHEET_CSP`), never inlined into the page, and the page shows it
 * in a frame with an empty `sandbox` attribute, so nothing in it runs.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { taskLabels } from "../../../deliver/state.js";
import { renderSheet } from "../../../proof/sheet.js";
import { proofSummary } from "../../../proof/summary.js";
import { noteActor } from "../../../exec/actor.js";
import { answererText } from "../../../exec/answerer.js";
import type { OfsEvent } from "../../../exec/events.js";
import type { GateAnswerFact } from "../../../numbers/gates.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { GateRecord, Store } from "../../../exec/store.js";
import { gateNoteView } from "../../../exec/gate-note.js";
import {
  answerableGates,
  gateSummary,
  noteStaleMinutes,
  type GateSummary,
} from "../../../runtime/records.js";
import type {
  AnsweredGateView,
  CommitView,
  InboxCountResponse,
  InboxGateView,
  InboxResponse,
} from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { HttpError, intParam, sendSheet } from "../http.js";
import { jsonNumber } from "../lenient.js";
import type { Route } from "../routes.js";
import { gateView } from "./overview.js";
import { findTask } from "./task.js";

/** Answered gates sent in one page by default, and at most. */
const ANSWERED_PAGE = 20;
const MAX_ANSWERED_PAGE = 200;

const BLOB_REF = /^blobs\/([0-9a-f]{64})$/;

/** Reads an evidence blob of the factory by its reference; undefined when it is not one or missing. */
function readBlobOf(store: Store, ref: string): Buffer | undefined {
  const sha = BLOB_REF.exec(ref)?.[1];
  if (sha === undefined) return undefined;
  try {
    return readFileSync(join(store.blobDir, sha));
  } catch {
    return undefined;
  }
}

/** Every commit the runtime made for the task, oldest first, with the paths it changed. */
function commitsOf(events: readonly OfsEvent[]): CommitView[] {
  const out: CommitView[] = [];
  for (const e of events) {
    if (e.type !== "workspace.committed") continue;
    const p = e.payload;
    const commit: CommitView = {
      repository: p.repository,
      commit: p.commit,
      paths: [...p.paths],
      pathCount: p.pathCount,
    };
    if (e.stage !== undefined) commit.stage = e.stage;
    // An event of an older version may lack the visit, or hold something else there.
    const visit = jsonNumber.safeParse(p.visit);
    if (visit.success) commit.visit = visit.data;
    if (e.time !== undefined) commit.at = e.time;
    out.push(commit);
  }
  return out;
}

/** An open gate with the task's request, the stage's accepted outputs, the commits and the sheet. */
function openGateView(store: Store, gate: GateSummary): InboxGateView {
  const request = store.getTask(gate.taskId)?.request ?? "";
  const events = store.events(gate.taskId);
  const plan = proofSummary(events).plan;
  const accepted = store.outputs(gate.taskId)[gate.stage];
  return {
    // The task's ticket key and name come from the log this already read.
    ...gateView(gate, request, taskLabels(events)),
    request,
    outputs: accepted
      ? { visit: accepted.visit, outputs: accepted.outputs }
      : null,
    commits: commitsOf(events),
    evidence: plan?.approved
      ? { sheet: true }
      : {
          sheet: false,
          reason:
            plan === null
              ? "no evidence sheet: this task has no proof plan"
              : "no evidence sheet yet: this task has a proof plan, but nobody has approved it",
        },
  };
}

/**
 * An answered gate: what was answered and who answered it. The gate table holds the answer, `by`,
 * the `delegate` when one answered, and `channel`; `interactive` is only in the `gate.answered`
 * event, which the factory's index folds (decision 90). The page decides from the three whether a
 * person answered; `answerer` is who answered in words (`foreman-bot (delegate)`, 333).
 */
export function answeredView(
  ctx: UiContext,
  entry: RegisteredFactory,
  store: Store,
  record: GateRecord,
): AnsweredGateView {
  const index = ctx.index(entry);
  const gate = gateSummary(entry, record, ctx.now(), index.task(record.taskId));
  const fact = index.gateAnswers.get(gate.id);
  const view: AnsweredGateView = {
    factory: gate.factory,
    id: gate.id,
    taskId: gate.taskId,
    taskTitle: titleOf(store.getTask(gate.taskId)?.request ?? ""),
    stage: gate.stage,
    gate: gate.gate,
    question: gate.question,
    expectedOutputs: gate.expectedOutputs,
    openedAt: gate.openedAt,
  };
  if (gate.ticket !== undefined) view.ticket = gate.ticket;
  if (gate.name !== undefined) view.name = gate.name;
  addAnswer(view, gate, record, fact);
  return view;
}

/** The answer of `gate` and who gave it, from the gate table first and the log where it has none. */
function addAnswer(
  view: AnsweredGateView,
  gate: GateSummary,
  record: GateRecord,
  fact: GateAnswerFact | undefined,
): void {
  if (gate.answers !== undefined) view.answers = gate.answers;
  const answeredAt = gate.answeredAt ?? fact?.at;
  if (answeredAt !== undefined) view.answeredAt = answeredAt;
  if (gate.choice !== undefined) view.choice = gate.choice;
  if (gate.text !== undefined) view.text = gate.text;
  const channel = record.channel ?? fact?.channel;
  if (channel !== undefined) view.channel = channel;
  if (fact?.interactive !== undefined) view.interactive = fact.interactive;
  addAnswerer(view, gate, fact);
}

/** Who answered: the kind, the delegate's name when one answered, and the two in words. */
function addAnswerer(
  view: AnsweredGateView,
  gate: GateSummary,
  fact: GateAnswerFact | undefined,
): void {
  const by = gate.answeredBy ?? fact?.by;
  const delegate = gate.delegate ?? fact?.delegate;
  if (delegate !== undefined) view.delegate = delegate;
  noteActor(view, fact?.actor);
  if (by === undefined) return;
  view.by = by;
  view.answerer = answererText(by, delegate);
}

function inbox(ctx: UiContext, url: URL): InboxResponse {
  const limit = intParam(url, "answered", ANSWERED_PAGE, MAX_ANSWERED_PAGE);
  const offset = intParam(url, "offset", 0);
  const now = ctx.now();
  const stale = () => noteStaleMinutes(ctx.home);
  const open: InboxGateView[] = [];
  const answered: AnsweredGateView[] = [];
  for (const entry of ctx.home.factories()) {
    const store = ctx.home.store(entry);
    for (const gate of answerableGates(store))
      open.push(
        openGateView(
          store,
          gateSummary(
            entry,
            gate,
            now,
            undefined,
            gateNoteView(store, gate, now, stale),
          ),
        ),
      );
    for (const gate of store.listGates({ status: "answered" }))
      answered.push(answeredView(ctx, entry, store, gate));
  }
  open.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  // Most recently answered first; a gate whose answer time the log does not hold sorts last.
  answered.sort((a, b) =>
    (b.answeredAt ?? "").localeCompare(a.answeredAt ?? ""),
  );
  const page = answered.slice(offset, offset + limit);
  const response: InboxResponse = {
    now: ctx.nowIso(),
    open,
    answered: page,
    answeredTotal: answered.length,
  };
  if (offset + page.length < answered.length)
    response.answeredNext = offset + page.length;
  return response;
}

/**
 * What needs a person, in two numbers: the open gates (the navigation's badge) and the failed
 * tasks. Their sum is the "Needs you" count of the overview, which the page also carries in the
 * document title, so one small request answers both.
 */
function inboxCount(ctx: UiContext): InboxCountResponse {
  let open = 0;
  let failed = 0;
  for (const entry of ctx.home.factories()) {
    const store = ctx.home.store(entry);
    open += answerableGates(store).length;
    failed += store.listTasks({ status: "failed" }).length;
  }
  return { now: ctx.nowIso(), open, failed, needsYou: open + failed };
}

export const routes: Route[] = [
  { pattern: /^\/api\/inbox$/, handle: ({ ctx, url }) => inbox(ctx, url) },
  { pattern: /^\/api\/inbox\/count$/, handle: ({ ctx }) => inboxCount(ctx) },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/sheet$/,
    handle: ({ ctx, params, res }) => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      const events = store.events(task.id);
      if (proofSummary(events).plan?.approved !== true)
        throw new HttpError(
          404,
          "this task has no approved proof plan, so it has no evidence sheet",
        );
      sendSheet(
        res,
        renderSheet(events, { readBlob: (ref) => readBlobOf(store, ref) }),
      );
      return undefined;
    },
  },
];
