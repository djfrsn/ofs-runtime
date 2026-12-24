/**
 * The inbox: `GET /api/inbox?answered=&offset=` (every open gate of every factory with what a
 * person needs to answer it, oldest first, the near matches that wait for an answer, and a page of answered gates, most recent first; of one
 * factory with `factory=`, and the answered ones narrowed by `gate=`, `by=`, `started=` and
 * `days=`, `inbox-history.ts`),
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
import type { OfsEvent } from "../../../exec/events.js";
import type { Store } from "../../../exec/store.js";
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
  TaskStartView,
} from "../api-types.js";
import type { UiContext } from "../context.js";
import { HttpError, intParam, sendSheet } from "../http.js";
import { jsonNumber } from "../lenient.js";
import type { Route } from "../routes.js";
import { gateView, startOf } from "./overview.js";
import { answeredView } from "./answered.js";
import type {
  HistoryGateView,
  InboxHistoryResponse,
  WaitingNearMatchView,
} from "./inbox-history-types.js";
import {
  answerDirection,
  DIRECTION_EVENTS,
  historyChoices,
  historyQuery,
  inHistory,
  whoAnswered,
  startedTask,
} from "./inbox-history.js";
import { waitingNearMatches } from "./near-matches.js";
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
function openGateView(
  store: Store,
  gate: GateSummary,
  startedBy: TaskStartView | undefined,
): InboxGateView {
  const request = store.getTask(gate.taskId)?.request ?? "";
  const events = store.events(gate.taskId);
  const plan = proofSummary(events).plan;
  const accepted = store.outputs(gate.taskId)[gate.stage];
  const view: InboxGateView = {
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
  if (startedBy !== undefined) view.startedBy = startedBy;
  return view;
}

/** An answered gate with who answered it, in one word, and how its task was started. */
function historyView(
  view: AnsweredGateView,
  startedBy: TaskStartView | undefined,
): HistoryGateView {
  const row: HistoryGateView = { ...view, who: whoAnswered(view) };
  if (startedBy !== undefined) row.startedBy = startedBy;
  return row;
}

/**
 * What only the gates of the page asked for are given, since each is read from its task's log:
 * where the answer sent the task, and who started the task.
 */
function addFromLog(store: Store, gate: HistoryGateView): void {
  const direction = answerDirection(
    store.eventsOf(gate.taskId, DIRECTION_EVENTS),
    gate,
  );
  if (direction !== undefined) gate.direction = direction;
  const createdBy = startedTask(store.eventsOf(gate.taskId, ["task.created"]));
  if (createdBy !== undefined) gate.createdBy = createdBy;
}

function inbox(ctx: UiContext, url: URL): InboxHistoryResponse {
  const limit = intParam(url, "answered", ANSWERED_PAGE, MAX_ANSWERED_PAGE);
  const offset = intParam(url, "offset", 0);
  const query = historyQuery(url);
  const { factory } = query;
  // A factory registered but never run has no store yet: its lists are empty, not an error.
  if (
    factory !== undefined &&
    !ctx.home.registered().some((entry) => entry.id === factory)
  )
    throw new HttpError(404, "no such factory");
  const now = ctx.now();
  const stale = () => noteStaleMinutes(ctx.home);
  const open: InboxGateView[] = [];
  const all: HistoryGateView[] = [];
  const nearMatches: WaitingNearMatchView[] = [];
  const stores = new Map<string, Store>();
  for (const entry of ctx.home.factories()) {
    if (factory !== undefined && entry.id !== factory) continue;
    const store = ctx.home.store(entry);
    stores.set(entry.id, store);
    nearMatches.push(...waitingNearMatches(entry, store));
    const index = ctx.index(entry);
    const startedBy = ({ taskId }: { taskId: string }) =>
      startOf(index.task(taskId));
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
          startedBy(gate),
        ),
      );
    for (const gate of store.listGates({ status: "answered" }))
      all.push(
        historyView(answeredView(ctx, entry, store, gate), startedBy(gate)),
      );
  }
  open.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  const answered = all.filter((gate) => inHistory(gate, query, now));
  // Most recently answered first; a gate whose answer time the log does not hold sorts last.
  answered.sort((a, b) =>
    (b.answeredAt ?? "").localeCompare(a.answeredAt ?? ""),
  );
  const page = answered.slice(offset, offset + limit);
  for (const gate of page) {
    const store = stores.get(gate.factory.id);
    if (store !== undefined) addFromLog(store, gate);
  }
  const response: InboxHistoryResponse = {
    now: ctx.nowIso(),
    open,
    answered: page,
    answeredTotal: answered.length,
    ...historyChoices(all),
  };
  if (nearMatches.length > 0)
    response.nearMatches = nearMatches.toSorted((a, b) =>
      a.nearMatch.at.localeCompare(b.nearMatch.at),
    );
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
