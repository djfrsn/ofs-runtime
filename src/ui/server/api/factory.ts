/**
 * The Blueprint:
 *
 *   GET /api/factory/<id>        the blueprint, the workers, what `extends` resolved to, the
 *                                diagnostics, and whether this machine can run the factory
 *   GET /api/factory/<id>/live   where each unfinished task is, and for each stage the entries
 *                                into it and the tasks that entered it
 *                                (`?stage=<name>` adds that stage's recent entries)
 *   GET /api/factory/<id>/files and /file        the factory's own files (`files.ts`)
 *
 * The map comes from the factory's files (`factory-map.ts`, `map-behind.ts`); the live layer comes from the event
 * log through the per-factory index, so a new event moves it without a reload.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { countByStage, type TaskStatusName } from "../../../numbers/index.js";
import type {
  FactoryLiveResponse,
  MapTaskPositionView,
  TaskCalledView,
  MapVisitView,
  TaskStatus,
} from "../api-types.js";
import { labelsOf } from "../../../deliver/state.js";
import { titleOf, type UiContext } from "../context.js";
import { routes as fileRoutes } from "./files.js";
import { HttpError } from "../http.js";
import { currentMap } from "../map-behind.js";
import type { Route } from "../routes.js";

/** Statuses of a task that has not finished: it is somewhere in the blueprint right now. */
const UNFINISHED: readonly TaskStatusName[] = [
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
];

function entry(ctx: UiContext, id: string): RegisteredFactory {
  const found = ctx.home.registered().find((e) => e.id === id);
  if (!found) throw new HttpError(404, "no such factory");
  return found;
}

function factoryLive(
  ctx: UiContext,
  id: string,
  stage: string | null,
): FactoryLiveResponse {
  const found = entry(ctx, id);
  const response: FactoryLiveResponse = {
    now: ctx.nowIso(),
    stages: {},
    positions: [],
    visits: [],
  };
  // A factory registered but never run has no store yet: nothing is anywhere, which is not an error.
  const store = ctx.home.tryStore(found);
  if (!store) return response;
  const index = ctx.index(found);
  const known = new Map<string, TaskCalledView & { status: TaskStatus }>();
  const positions: MapTaskPositionView[] = [];
  for (const task of store.listTasks()) {
    const facts = index.task(task.id);
    const called = { title: titleOf(task.request), ...labelsOf(facts) };
    known.set(task.id, { ...called, status: task.status });
    if (facts.stage === undefined || !UNFINISHED.includes(task.status))
      continue;
    const position: MapTaskPositionView = {
      id: task.id,
      ...called,
      status: task.status,
      stage: facts.stage,
    };
    if (facts.statusSince !== undefined) position.since = facts.statusSince;
    positions.push(position);
  }
  positions.sort(
    (a, b) =>
      (b.since ?? "").localeCompare(a.since ?? "") || a.id.localeCompare(b.id),
  );
  const here = countByStage(positions);
  for (const [name, entries] of Object.entries(index.stages.entries))
    response.stages[name] = {
      here: here[name] ?? 0,
      entries,
      tasks: index.stages.tasks[name] ?? 0,
    };
  for (const [name, count] of Object.entries(here))
    response.stages[name] ??= { here: count, entries: 0, tasks: 0 };
  response.positions = positions;
  if (stage !== null && stage !== "") {
    response.visits = (index.stages.recent[stage] ?? []).map(
      (visit): MapVisitView => {
        const task = known.get(visit.taskId);
        return {
          taskId: visit.taskId,
          ...(task ?? { title: "", status: "queued" }),
          visit: visit.visit,
          at: visit.at,
        };
      },
    );
  }
  return response;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)$/,
    handle: ({ ctx, params }) =>
      currentMap(ctx, entry(ctx, params["id"] ?? "")),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/live$/,
    handle: ({ ctx, params, url }) =>
      factoryLive(ctx, params["id"] ?? "", url.searchParams.get("stage")),
  },
  ...fileRoutes,
];
