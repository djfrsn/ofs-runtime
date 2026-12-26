/** `GET /api/overview`: what needs a person, what runs, what failed, what it cost, per factory. */
import {
  costOf,
  countByStatus,
  standardRanges,
  TASK_STATUSES,
  type TaskFacts,
} from "../../../numbers/index.js";
import { labelsOf, type TaskLabels } from "../../../deliver/state.js";
import { noteActor } from "../../../exec/actor.js";
import { gateNoteView } from "../../../exec/gate-note.js";
import type { Store, TaskRecord } from "../../../exec/store.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { slotLimit } from "../../../runtime/factory-slots.js";
import type { MachineStatus } from "../../../runtime/machine-status.js";
import {
  answerableGates,
  gateSummary,
  taskHolds,
  type GateSummary,
} from "../../../runtime/records.js";
import type {
  CostView,
  FactoryCardView,
  FactoryMapResponse,
  FailedTaskView,
  GateNoteView,
  GateView,
  HeldTaskView,
  MachineView,
  OverviewResponse,
  TaskStartView,
} from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { factoryMap } from "../factory-map.js";
import type { FactoryIndex } from "../index-cache.js";
import type { Route } from "../routes.js";
import type { LooksFinishedView } from "./near-match-types.js";
import { tasksThatLookFinished } from "./near-matches.js";
import { pullOf } from "./named-pulls.js";
import { blocks } from "./blocked-gates.js";
import { momentOf } from "./doing.js";
import {
  completedIn,
  landedByHand,
  listedCounts,
  NONE_LISTED,
} from "./overview-counts.js";

/** How a task was started, as its `task.created` says; undefined for a task without that event. */
export function startOf({
  createdAt,
  trigger,
  startedBy,
}: TaskFacts): TaskStartView | undefined {
  if (createdAt === undefined) return undefined;
  if (trigger !== undefined)
    return trigger.cause === "asked" && startedBy !== undefined
      ? { kind: "trigger", ...trigger, by: startedBy }
      : { kind: "trigger", ...trigger };
  return startedBy === undefined
    ? { kind: "manual" }
    : { kind: "manual", by: startedBy };
}

export function gateView(
  gate: GateSummary,
  request: string,
  /** The ticket key and name of the gate's task, when the caller read them (else the gate's). */
  labels: TaskLabels = gate,
): GateView {
  const view: GateView = {
    factory: gate.factory,
    id: gate.id,
    taskId: gate.taskId,
    taskTitle: titleOf(request),
    stage: gate.stage,
    gate: gate.gate,
    question: gate.question,
    presented: gate.presented,
    expectedOutputs: gate.expectedOutputs,
    mode: gate.mode,
    openedAt: gate.openedAt,
    answerCommands: gate.answerCommands,
  };
  Object.assign(view, labelsOf(labels));
  if (gate.answers !== undefined) view.answers = gate.answers;
  // Who is looking at the gate, when someone said so (`ofs gate note`). The page shows it and
  // cannot write one: only the CLI writes a note.
  if (gate.note !== undefined) {
    const note: GateNoteView = {
      by: gate.note.by,
      text: gate.note.text,
      at: gate.note.at,
      stale: gate.note.stale,
    };
    if (gate.note.delegate !== undefined) note.delegate = gate.note.delegate;
    noteActor(note, gate.note.actor);
    view.note = note;
  }
  return view;
}

function failedTaskView(
  factory: FailedTaskView["factory"],
  t: TaskRecord,
  facts: TaskFacts,
): FailedTaskView {
  const item: FailedTaskView = {
    factory,
    id: t.id,
    title: titleOf(t.request),
  };
  Object.assign(item, labelsOf(facts));
  if (t.failureReason !== undefined) item.failureReason = t.failureReason;
  if (facts.statusSince !== undefined) item.since = facts.statusSince;
  if (facts.stage !== undefined) item.stage = facts.stage;
  const startedBy = startOf(facts);
  if (startedBy !== undefined) item.startedBy = startedBy;
  if (t.resolved !== undefined) item.resolved = t.resolved;
  return item;
}

/** The events that begin a hold, each with the kind of hold it begins. */
const HOLD_EVENTS = new Map([
  ["gate.reopened", "gate-reopened"],
  ["agent.passed_over", "no-agent"],
  ["task.paused", "paused"],
]);

/** The tasks of a log that something held at some time, and when each kind of hold last began. */
interface EverHeld {
  lastSeq: number;
  readonly tasks: Map<string, Map<string, string>>;
}

/** Kept for as long as the store is: a log only grows, so each event is read once. */
const everHeld = new WeakMap<Store, EverHeld>();

function readEverHeld(store: Store): EverHeld["tasks"] {
  const known = everHeld.get(store) ?? { lastSeq: 0, tasks: new Map() };
  everHeld.set(store, known);
  const max = store.maxSeq();
  if (max <= known.lastSeq) return known.tasks;
  for (const row of store.rawEvents({
    afterSeq: known.lastSeq,
    types: [...HOLD_EVENTS.keys()],
  })) {
    const time = readEventBody(row.body)?.time;
    const kind = HOLD_EVENTS.get(row.type);
    if (time === undefined || kind === undefined) continue;
    const began = known.tasks.get(row.taskId) ?? new Map<string, string>();
    known.tasks.set(row.taskId, began.set(kind, time));
  }
  // An event written since `max` was read is read once more the next time, which changes nothing.
  known.lastSeq = max;
  return known.tasks;
}

/**
 * The held tasks of a factory that need a person. A gate among `open` says by itself that its task
 * waits, and a task somebody paused waits because they wanted it to.
 */
function heldTasks(
  entry: RegisteredFactory,
  store: Store,
  index: FactoryIndex,
  open: ReadonlySet<string>,
): HeldTaskView[] {
  const held: HeldTaskView[] = [];
  for (const [id, began] of readEverHeld(store)) {
    const task = store.getTask(id);
    if (task === undefined) continue;
    const hold = taskHolds(store, task).find(
      ({ kind, gateId }) =>
        kind !== "paused" && (gateId === undefined || !open.has(gateId)),
    );
    if (hold === undefined) continue;
    const facts = index.task(id);
    const { stage } = facts;
    const startedBy = startOf(facts);
    const since = began.get(hold.kind);
    const view: HeldTaskView = {
      factory: { id: entry.id, name: entry.name },
      id,
      title: titleOf(task.request),
      kind: hold.kind,
      message: hold.message,
    };
    Object.assign(view, labelsOf(facts));
    if (since !== undefined) view.since = since;
    if (stage !== undefined) view.stage = stage;
    if (startedBy !== undefined) view.startedBy = startedBy;
    held.push(view);
  }
  return held;
}

/** When the task of a factory that was created last was created. */
function lastTaskAt(index: FactoryIndex): string | undefined {
  let last: string | undefined;
  for (const { createdAt } of index.facts.values())
    if (createdAt !== undefined && (last === undefined || createdAt > last))
      last = createdAt;
  return last;
}

type FilesCheck = Pick<
  FactoryCardView,
  "thingsToFix" | "fileErrors" | "defaultBranch"
>;

/** The two counts of what the factory's map says stops it. */
function countsOf(
  map: FactoryMapResponse,
): Pick<FilesCheck, "thingsToFix" | "fileErrors"> {
  const { readiness, diagnostics, workers } = map;
  if (readiness.canRun) return { thingsToFix: 0, fileErrors: 0 };
  const thingsToFix =
    readiness.unmappedRoles.length +
    readiness.missingAdapters.length +
    readiness.missingCheckouts.length +
    readiness.other.length +
    (readiness.renamed === undefined ? 0 : 1);
  // The map has workers, and looks at the machine, only when the files validate.
  if (workers.length > 0) return { thingsToFix, fileErrors: 0 };
  // The folder is gone or its source cannot be read: there are no files to judge.
  if (thingsToFix > 0) return { thingsToFix };
  const errors = diagnostics.filter(({ severity }) => severity === "error");
  return { fileErrors: errors.length };
}

/** Files change without an event, so a check of them is made again when it is older than this. */
const FILES_CHECK_MS = 30_000;

interface KeptCheck {
  readonly at: number;
  /** The machine config it was made under: a checkout that is mapped, or an agent chosen, ends it. */
  readonly config: unknown;
  readonly check: Promise<FilesCheck>;
}

const filesChecks = new WeakMap<UiContext, Map<string, KeptCheck>>();

/** Whether the factory's files validate and can run here, and its usual branch. What could not be found out is absent. */
function filesCheck(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<FilesCheck> {
  const checks = filesChecks.get(ctx) ?? new Map<string, KeptCheck>();
  filesChecks.set(ctx, checks);
  const now = ctx.now();
  const kept = checks.get(entry.id);
  const config = ctx.home.config();
  if (
    kept !== undefined &&
    kept.config === config &&
    Math.abs(now - kept.at) < FILES_CHECK_MS
  )
    return kept.check;
  const check = factoryMap(ctx, entry).then(
    (map): FilesCheck => {
      const { defaultBranch } = map.factory;
      return {
        ...countsOf(map),
        ...(defaultBranch !== undefined && { defaultBranch }),
      };
    },
    () => ({}),
  );
  checks.set(entry.id, { at: now, config, check });
  return check;
}

function machineView({
  slots,
  limit,
  runtimeProcess,
  handingOver,
}: MachineStatus & { limit: number }): MachineView {
  const view: MachineView = {
    slotsUsed: slots.length,
    limit,
    runtimeAlive: runtimeProcess?.alive ?? false,
  };
  const old = handingOver.filter(({ silent }) => !silent);
  if (old.length > 0)
    view.handingOver = old.reduce((n, { steps }) => n + steps, 0);
  return view;
}

async function overview(ctx: UiContext): Promise<OverviewResponse> {
  const { home } = ctx;
  // First, and all at once: what follows reads the stores in one step.
  const checks = new Map<string, FilesCheck>();
  await Promise.all(
    home.registered().map(async (entry) => {
      checks.set(entry.id, await filesCheck(ctx, entry));
    }),
  );
  const now = ctx.now();
  const ranges = standardRanges(now, ctx.offsetMinutes());
  const gates: GateView[] = [];
  const failed: FailedTaskView[] = [];
  const held: HeldTaskView[] = [];
  const looksFinished: LooksFinishedView[] = [];
  const factories: FactoryCardView[] = [];
  let queued = 0;
  const machine = home.machine();
  const moment = momentOf(ctx);
  for (const entry of home.factories()) {
    const store = home.store(entry);
    const index = ctx.index(entry);
    const counts = countByStatus([]);
    const byStatus = store.countTasksByStatus();
    for (const status of TASK_STATUSES) {
      const n = byStatus[status];
      if (n !== undefined) counts[status] = n;
    }
    queued += counts.queued;
    const open = answerableGates(store);
    for (const g of open) {
      const view = gateView(
        gateSummary(entry, g, now, undefined, gateNoteView(store, g, now)),
        store.getTask(g.taskId)?.request ?? "",
        index.task(g.taskId),
      );
      const startedBy = startOf(index.task(g.taskId));
      if (startedBy !== undefined) view.startedBy = startedBy;
      gates.push({ ...view, ...pullOf(ctx, index, g.taskId) });
    }
    for (const t of store.listTasks({ status: "failed" }))
      failed.push({
        ...failedTaskView(
          { id: entry.id, name: entry.name },
          t,
          index.task(t.id),
        ),
        ...pullOf(ctx, index, t.id),
      });
    for (const task of heldTasks(
      entry,
      store,
      index,
      new Set(open.map(({ id }) => id)),
    ))
      held.push({ ...task, ...pullOf(ctx, index, task.id) });
    looksFinished.push(...tasksThatLookFinished(entry, store, index));
    const cost = (range: typeof ranges.today): CostView =>
      costOf(index.turns, range);
    const byHand = landedByHand(store, index);
    const card: FactoryCardView = {
      id: entry.id,
      name: entry.name,
      repositories: home.repositories(entry),
      counts,
      listed: listedCounts(
        store,
        {
          atOpenGate: new Set(open.map(({ taskId }) => taskId)),
          blocked: new Set(
            open.filter((gate) => blocks(store, gate)).map((g) => g.taskId),
          ),
          everHeld: readEverHeld(store).keys(),
          byHand,
        },
        { index, moment, now },
      ),
      openGates: open.length,
      cost: { today: cost(ranges.today), week: cost(ranges.week) },
      completedWeek: completedIn(index, ranges.week, byHand),
      ...checks.get(entry.id),
    };
    const last = lastTaskAt(index);
    if (last !== undefined) card.lastTaskAt = last;
    factories.push(card);
  }
  // A factory registered but never run has no state store yet: a card with nothing in it, not a problem.
  const problems = home.problems();
  for (const { entry, problem } of problems) {
    if (problem.kind !== "missing") continue;
    factories.push({
      id: entry.id,
      name: entry.name,
      repositories: home.repositories(entry),
      counts: countByStatus([]),
      listed: NONE_LISTED,
      openGates: 0,
      cost: { today: costOf([]), week: costOf([]) },
      completedWeek: 0,
      ...checks.get(entry.id),
      fresh: true,
    });
  }
  gates.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  failed.sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""));
  held.sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""));
  return {
    now: ctx.nowIso(),
    machine: machineView({
      ...machine,
      limit: slotLimit(home.config(), (entry) => home.tryStore(entry)),
    }),
    gates,
    failed,
    held,
    looksFinished,
    factories,
    problems: problems
      .filter(({ problem }) => problem.kind !== "missing")
      .map(({ entry, problem }) => ({
        id: entry.id,
        name: entry.name,
        kind: problem.kind,
        message: problem.message,
      })),
    registered: home.registered().length,
    queued,
  };
}

export const routes: Route[] = [
  { pattern: /^\/api\/overview$/, handle: ({ ctx }) => overview(ctx) },
];
