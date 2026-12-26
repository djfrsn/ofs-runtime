/**
 * One task: `GET /api/task/<id>` (header), `/api/task/<id>/events?after=&limit=` (a page of its
 * log, texts reduced to references), `/api/task/<id>/event/<event-id>` (one event exactly as
 * stored, for the raw view), `/api/task/<id>/text/<event-id>?path=&offset=&limit=` (the full text
 * of one `TextRef` of an event, paged).
 */
import {
  asCorrected,
  correctedModels,
  foldStageVisit,
  reworkCount,
  VISIT_EVENT_TYPES,
  type OpenTurn,
  type StageVisit,
} from "../../../numbers/index.js";
import { z } from "zod";
import { noteActor } from "../../../exec/actor.js";
import { runningStep } from "../../../exec/pause.js";
import { stopLosesCommand } from "../../../exec/pause-cut.js";
import { workEvents } from "../../../exec/rounds.js";
import { TERMINAL_STATUSES, type Store } from "../../../exec/store.js";
import {
  getTask,
  withTaskDecisions,
  readTaskEventsPage,
} from "../../../runtime/read.js";
import {
  presentDigest,
  withPresentFactory,
} from "../../../runtime/present-factory.js";
import { locateTask, LookupError } from "../../../runtime/records.js";
import type { TaskDetail } from "../../../runtime/task-detail.js";
import {
  BASE_LOG_TYPES,
  filesOf,
  namedBase,
} from "../../../runtime/named-base.js";
import type {
  EventsPageResponse,
  RepositoryView,
  StageVisitView,
  TaskBranchesView,
  TaskDetailView,
  TaskDocumentView,
  TaskResponse,
  TurnInProgressView,
} from "../api-types.js";
import type { UiContext } from "../context.js";
import { HttpError, intParam } from "../http.js";
import type { Route } from "../routes.js";
import { answeredView } from "./answered.js";
import {
  ATTEMPT_EVENT_TYPES,
  type AttemptsByVisit,
  foldAttempt,
  withAttempts,
} from "./attempts.js";
import { nearMatchDetail } from "./near-matches.js";
import { gateView, startOf } from "./overview.js";
import { queuePlace } from "./queue-place.js";
import { roundsDetail } from "./rounds.js";
import { stepInDetail } from "./step-ins.js";
import { toldOf } from "./told.js";
import { sendBlob, sendPage } from "./blobs.js";
import { readEventBody } from "../event-body.js";
import type { Json } from "../../../model/types.js";
import { slimEvent, valueAt } from "../slim.js";
import { taskVeil } from "../grade-veil.js";
import { withoutRunner } from "./doing.js";
import { asItRuns, runSinceOf } from "./run-times.js";
import { taskRow } from "./tasks.js";

const TASK_ID = /^t-[a-z0-9]{4,16}$/;
const EVENT_ID = /^e-[a-z0-9]{4,32}$/;
const TEXT_PATH = /^payload(\.[A-Za-z0-9_-]{1,64}){1,6}$/;
const MAX_EVENTS_PAGE = 1000;

/** What a text path of an event names: a `TextRef`, whose text is inline or in a blob. */
const textAtPath = z.object({
  text: z.string().optional().catch(undefined),
  blob: z.string().optional().catch(undefined),
});

/** The factory, store and record of a task id from a URL: 400 when it is not an id, 404 when unknown. */
export function findTask(ctx: UiContext, taskId: string) {
  if (!TASK_ID.test(taskId)) throw new HttpError(400, "not a task id");
  try {
    return locateTask(ctx.home, taskId);
  } catch (error) {
    if (error instanceof LookupError) throw new HttpError(404, error.message);
    throw error;
  }
}

/**
 * One row per stage visit of the task, folded from the few event types `src/numbers/visits.ts`
 * reads (the log is read by type, so a long task costs no more than its stage events).
 */
function stageVisitViews(store: Store, taskId: string): StageVisitView[] {
  const visits: StageVisit[] = [];
  const attempts: AttemptsByVisit = new Map();
  const types = [...new Set([...VISIT_EVENT_TYPES, ...ATTEMPT_EVENT_TYPES])];
  const events = store
    .rawTaskEvents(taskId, { types })
    .flatMap((row) => readEventBody(row.body) ?? []);
  const models = correctedModels(events);
  for (const event of events) {
    foldStageVisit(visits, asCorrected(event, models));
    foldAttempt(attempts, event);
  }
  return withAttempts(
    visits.map((v) => ({ ...v, cost: { ...v.cost } })),
    attempts,
  );
}

/** The findings of the task's last run; no field for a task without any (docs/guarantees.md). */
const findingsOf = ({
  findings,
}: Pick<TaskDetailView, "findings">): Pick<TaskDetailView, "findings"> =>
  findings === undefined ? {} : { findings };

/** That the task's delivery had nothing to deliver; no field for any other task. */
const nothingOf = ({
  nothingDelivered,
}: Pick<TaskDetailView, "nothingDelivered">): Pick<
  TaskDetailView,
  "nothingDelivered"
> => (nothingDelivered === undefined ? {} : { nothingDelivered });

/** What was found in the task's change after the merge, and what caused the task; else no fields. */
const qaOf = ({
  qa,
  causedBy,
}: Pick<TaskDetailView, "qa" | "causedBy">): Pick<
  TaskDetailView,
  "qa" | "causedBy"
> => ({
  ...(qa !== undefined && { qa }),
  ...(causedBy !== undefined && { causedBy }),
});

/** The digest of the factory's present files, for a task that runs on older ones. */
const olderOf = ({
  factoryNow,
}: Pick<TaskDetailView, "factoryNow">): Pick<TaskDetailView, "factoryNow"> =>
  factoryNow === undefined ? {} : { factoryNow };

/** The files change without an event, and the page is read often: they are read again after this. */
const PRESENT_MS = 5_000;

type PresentDigests = Map<
  string,
  { at: number; digest: ReturnType<typeof presentDigest> }
>;

const presentDigests = new WeakMap<UiContext, PresentDigests>();

/** `presentDigest`, read once for all the reads of a factory's tasks within `PRESENT_MS`. */
function presentFor(ctx: UiContext): typeof presentDigest {
  const known: PresentDigests = presentDigests.get(ctx) ?? new Map();
  presentDigests.set(ctx, known);
  return (source, entry) => {
    const now = performance.now();
    const last = known.get(entry.id);
    if (last !== undefined && now - last.at < PRESENT_MS) return last.digest;
    const digest = presentDigest(source, entry);
    known.set(entry.id, { at: now, digest });
    return digest;
  };
}

/** The row's states, and that none are recorded for a task from before its factory named any. */
const statesOf = ({
  states,
}: ReturnType<typeof getTask>): Pick<TaskDetailView, "states"> =>
  states === undefined ? {} : { states };

/** What a stop of the task would cut now (`ofs stop <task>`), when a runner has a step of it. */
function cutsOf(store: Store, taskId: string): Pick<TaskDetailView, "cuts"> {
  const running = runningStep(store, taskId);
  if (running === undefined) return {};
  return stopLosesCommand(store, taskId)
    ? { cuts: { ...running, commandLost: true } }
    : { cuts: running };
}

/**
 * The branch the task begins from and the one it lands in, each only where something recorded says
 * it: the default branch a checkout has now may be another than the one the task was cut from.
 */
function branchesOfTask(
  store: Store,
  { id, onto, targetBranch, startBranch, branchChoice }: TaskDetail,
): Pick<TaskDetailView, "branches"> {
  // An agent that kept to the factory's branch recorded its name with the choice.
  const kept =
    branchChoice?.use === "default" ? branchChoice.branch : undefined;
  const from = onto?.branch ?? startBranch ?? targetBranch ?? kept;
  const landsIn =
    namedBase(filesOf(store, id), workEvents(store, id, BASE_LOG_TYPES)) ??
    kept;
  const branches: TaskBranchesView = {
    ...(from !== undefined && { from }),
    ...(landsIn !== undefined && { landsIn }),
    ...(branchChoice !== undefined && { choice: branchChoice }),
  };
  return Object.keys(branches).length === 0 ? {} : { branches };
}

async function taskDetailView(
  ctx: UiContext,
  taskId: string,
): Promise<TaskResponse> {
  const { entry, store, task: kept } = findTask(ctx, taskId);
  const task = asItRuns(store, kept);
  const now = ctx.now();
  // This server's clock, so a gate's note is as stale here as it is in the inbox and the overview.
  // The effort of each turn is on its event (the events endpoint), so the header reads none.
  const plain = getTask(ctx.home, taskId, {
    transcriptCost: false,
    reportedEffort: false,
    now,
  });
  const detail = await withPresentFactory(
    ctx.home,
    await withTaskDecisions(ctx.home, plain),
    presentFor(ctx),
  );
  const facts = ctx.index(entry).task(taskId);
  const end =
    TERMINAL_STATUSES.some((status) => status === task.status) &&
    facts.statusSince !== undefined
      ? Date.parse(facts.statusSince)
      : now;
  const view: TaskDetailView = {
    ...taskRow(ctx, entry, task),
    ...statesOf(detail),
    ...stepInDetail(store, task),
    ...toldOf(store, task),
    ...cutsOf(store, taskId),
    ...queuePlace(ctx, entry, task),
    ...roundsDetail(store, taskId, detail.rounds),
    request: detail.request,
    position: detail.position,
    workspace: detail.workspace,
    repositories: detail.repositories.map((r) => {
      const repository: RepositoryView = {
        repository: r.repository,
        branch: r.branch,
        path: r.path,
        present: r.present,
        baseCommit: r.baseCommit,
      };
      if (r.headCommit !== undefined) repository.headCommit = r.headCommit;
      return repository;
    }),
    ...runSinceOf(store, taskId),
    durationMs: Math.max(0, end - task.createdAt),
    agentTime: { ...facts.agentTime },
    visits: facts.visits,
    stageVisits: stageVisitViews(store, taskId),
    openGates: detail.openGates.map((g) => gateView(g, task.request)),
    answeredGates: store
      .listGates({ taskId, status: "answered" })
      .map((gate) => answeredView(ctx, entry, store, gate)),
    finallyProblems: detail.finallyProblems,
    eventCount: store.countTaskEvents(taskId),
    documents: detail.documents.map((d) => {
      const document: TaskDocumentView = {
        name: d.name,
        title: d.title,
        kind: d.kind,
        size: d.size,
        version: d.version,
        by: d.by,
        at: d.at,
      };
      noteActor(document, d.actor);
      return document;
    }),
    rework: reworkCount(facts),
    runtimeAlive: ctx.home.machine().runtimeProcess?.alive ?? false,
    ...findingsOf(detail),
    ...nothingOf(detail),
    ...qaOf(detail),
    ...olderOf(detail),
  };
  if (task.failureReason !== undefined) view.failureReason = task.failureReason;
  view.documentsLeftOut = detail.documentsLeftOut;
  if (detail.onto !== undefined)
    view.onto = { task: detail.onto.task, branch: detail.onto.branch };
  if (detail.effort !== undefined) view.effort = { ...detail.effort };
  if (detail.criteriaProposal !== undefined)
    view.criteriaProposal = detail.criteriaProposal;
  // Where the task's factory was read from (414); absent for a task from before the record.
  if (detail.factorySource !== undefined)
    view.factorySource = { ...detail.factorySource };
  if (detail.createdBy !== undefined) view.createdBy = detail.createdBy;
  Object.assign(view, branchesOfTask(store, detail));
  view.decisions = detail.decisions;
  view.nearMatch = detail.nearMatch;
  Object.assign(view, nearMatchDetail(store, taskId));
  const startedBy = startOf(facts);
  if (startedBy !== undefined) view.startedBy = startedBy;
  if (detail.delivery !== undefined) {
    const d = detail.delivery;
    view.delivery = {
      url: d.url,
      number: d.number,
      base: d.base,
      head: d.head,
      draft: d.draft,
      action: d.action,
    };
    if (detail.stack !== undefined) view.delivery.stack = detail.stack.urls;
  }
  const inFlight = turnInProgress(
    task.status,
    facts.openTurn,
    !withoutRunner({
      store,
      task,
      moment: { runner: () => view.runtimeAlive },
    }),
  );
  if (inFlight !== undefined) view.turnInProgress = inFlight;
  return { now: ctx.nowIso(), task: view };
}

/**
 * The turn a person can see running: the task's latest `turn.started` with no answer yet
 * (`OpenTurn`), while the task is still `running`. A task that left `running`, or whose turn
 * completed, has none. When nothing runs the task (`withoutRunner`) the turn was started and nothing
 * runs it now (docs/ui.md).
 */
function turnInProgress(
  status: string,
  open: OpenTurn | undefined,
  runtimeAlive: boolean,
): TurnInProgressView | undefined {
  if (open === undefined || status !== "running") return undefined;
  const view: TurnInProgressView = {
    kind: open.kind,
    sessionKey: open.sessionKey,
    attempt: open.attempt,
    startedAt: open.startedAt,
    runtimeAlive,
  };
  if (open.visit !== undefined) view.visit = open.visit;
  if (open.stage !== undefined) view.stage = open.stage;
  if (open.worker !== undefined) view.worker = open.worker;
  if (open.adapter !== undefined) view.adapter = open.adapter;
  if (open.model !== undefined) view.model = open.model;
  return view;
}

function eventsPage(
  ctx: UiContext,
  taskId: string,
  url: URL,
): EventsPageResponse {
  const veil = taskVeil(ctx, findTask(ctx, taskId), taskId);
  const after = intParam(url, "after", 0);
  const limit = Math.max(1, intParam(url, "limit", 500, MAX_EVENTS_PAGE));
  const { rows, total } = readTaskEventsPage(ctx.home, taskId, {
    afterSeq: after,
    limit,
  });
  const events = rows.map((r) => slimEvent(r.seq, r.type, veil.row(r).body));
  const last = rows[rows.length - 1];
  return {
    events,
    next: last ? last.seq : after,
    done: rows.length < limit,
    total,
  };
}

function rawEvent(ctx: UiContext, taskId: string, eventId: string) {
  const { entry, store } = findTask(ctx, taskId);
  if (!EVENT_ID.test(eventId)) throw new HttpError(400, "not an event id");
  const row = store.rawEvent(eventId);
  if (!row || row.taskId !== taskId)
    throw new HttpError(404, "no such event in this task");
  return { store, row: taskVeil(ctx, { entry, store }, taskId).row(row) };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)$/,
    handle: ({ ctx, params }) => taskDetailView(ctx, params["task"] ?? ""),
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/events$/,
    handle: ({ ctx, params, url }) =>
      eventsPage(ctx, params["task"] ?? "", url),
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/event\/(?<event>[^/]+)$/,
    handle: ({ ctx, params }) => {
      const { row } = rawEvent(
        ctx,
        params["task"] ?? "",
        params["event"] ?? "",
      );
      // The stored text, without a hidden grade, parsed only to send it as JSON (an unreadable body is sent as a string).
      try {
        const event: Json = JSON.parse(row.body);
        return { seq: row.seq, event };
      } catch {
        return { seq: row.seq, event: row.body };
      }
    },
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/text\/(?<event>[^/]+)$/,
    handle: ({ ctx, params, url, res }) => {
      const { store, row } = rawEvent(
        ctx,
        params["task"] ?? "",
        params["event"] ?? "",
      );
      const path = url.searchParams.get("path") ?? "";
      if (!TEXT_PATH.test(path))
        throw new HttpError(
          400,
          "path must name a text of the payload, such as payload.reply",
        );
      let ref: Json | undefined;
      try {
        ref = valueAt(JSON.parse(row.body), path);
      } catch {
        ref = undefined;
      }
      const found = textAtPath.safeParse(ref);
      const { text, blob } = found.success ? found.data : {};
      if (text !== undefined) {
        const bytes = Buffer.from(text, "utf8");
        sendPage(
          res,
          (start, length) => bytes.subarray(start, start + length),
          bytes.length,
          url,
        );
        return undefined;
      }
      const sha =
        blob === undefined
          ? undefined
          : /^blobs\/([0-9a-f]{64})$/.exec(blob)?.[1];
      if (sha === undefined) throw new HttpError(404, "no text at that path");
      sendBlob(res, store.blobDir, sha, url);
      return undefined;
    },
  },
];
