/** `GET /api/overview`: what needs a person, what runs, what failed, what it cost, per factory. */
import {
  costOf,
  countByStatus,
  standardRanges,
  TASK_STATUSES,
} from "../../../numbers/index.js";
import { gateNoteView } from "../../../exec/gate-note.js";
import {
  answerableGates,
  gateSummary,
  noteStaleMinutes,
  type GateSummary,
} from "../../../runtime/records.js";
import type {
  CostView,
  FactoryCardView,
  FailedTaskView,
  GateNoteView,
  GateView,
  OverviewResponse,
} from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import type { Route } from "../routes.js";

export function gateView(gate: GateSummary, request: string): GateView {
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
  if (gate.answers !== undefined) view.answers = gate.answers;
  // Who is looking at the gate, when someone said so (`ofs gate note`). The page shows it and
  // cannot write one: only the CLI writes a note.
  if (gate.note !== undefined) {
    const note: GateNoteView = {
      by: gate.note.by,
      text: gate.note.text,
      at: gate.note.at,
      stale: gate.note.stale,
      staleAfterSeconds: gate.note.staleAfterSeconds,
    };
    if (gate.note.delegate !== undefined) note.delegate = gate.note.delegate;
    view.note = note;
  }
  return view;
}

function overview(ctx: UiContext): OverviewResponse {
  const { home } = ctx;
  const now = ctx.now();
  const stale = () => noteStaleMinutes(home);
  const ranges = standardRanges(now, ctx.offsetMinutes());
  const gates: GateView[] = [];
  const failed: FailedTaskView[] = [];
  const factories: FactoryCardView[] = [];
  let queued = 0;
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
    for (const g of open)
      gates.push(
        gateView(
          gateSummary(entry, g, now, gateNoteView(store, g, now, stale)),
          store.getTask(g.taskId)?.request ?? "",
        ),
      );
    for (const t of store.listTasks({ status: "failed" })) {
      const item: FailedTaskView = {
        factory: { id: entry.id, name: entry.name },
        id: t.id,
        title: titleOf(t.request),
      };
      if (t.failureReason !== undefined) item.failureReason = t.failureReason;
      const since = index.task(t.id).statusSince;
      if (since !== undefined) item.since = since;
      failed.push(item);
    }
    const cost = (range: typeof ranges.today): CostView =>
      costOf(index.turns, range);
    factories.push({
      id: entry.id,
      name: entry.name,
      repositories: home.repositories(entry),
      counts,
      openGates: open.length,
      cost: { today: cost(ranges.today), week: cost(ranges.week) },
    });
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
      openGates: 0,
      cost: { today: costOf([]), week: costOf([]) },
      fresh: true,
    });
  }
  gates.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  failed.sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""));
  const machine = home.machine();
  return {
    now: ctx.nowIso(),
    machine: {
      slotsUsed: machine.slots.length,
      limit: machine.limit,
      runtimeAlive: machine.runtimeProcess?.alive ?? false,
    },
    gates,
    failed,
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
