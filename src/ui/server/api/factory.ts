/**
 * The factory map:
 *
 *   GET /api/factory/<id>        the blueprint, the workers, what `extends` resolved to, the
 *                                diagnostics, and whether this machine can run the factory
 *   GET /api/factory/<id>/live   where each unfinished task is, and the entries into each stage
 *                                (`?stage=<name>` adds that stage's recent entries)
 *
 * The map comes from the factory's files (`factory-map.ts`); the live layer comes from the event
 * log through the per-factory index, so a new event moves it without a reload.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { countByStage, type TaskStatusName } from "../../../numbers/index.js";
import type {
  FactoryLiveResponse,
  FactoryMapResponse,
  MapTaskPositionView,
  MapVisitView,
  TaskStatus,
} from "../../web/api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { factoryMap } from "../factory-map.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

/** Statuses of a task that has not finished: it is somewhere in the blueprint right now. */
const UNFINISHED: readonly TaskStatusName[] = [
  "queued",
  "running",
  "waiting_gate",
];

function entry(ctx: UiContext, id: string): RegisteredFactory {
  const found = ctx.home.registered().find((e) => e.id === id);
  if (!found) throw new HttpError(404, "no such factory");
  return found;
}

/** `/api/factory` with no id: the first registered factory, so the navigation needs no id. */
function firstMap(
  ctx: UiContext,
): Promise<FactoryMapResponse> | FactoryMapResponse {
  const first = ctx.home.registered()[0];
  if (first) return factoryMap(ctx, first);
  return {
    now: ctx.nowIso(),
    factory: { id: "", name: "", repositories: [] },
    factories: [],
    workers: [],
    components: [],
    permissions: {
      default: "deny",
      rules: [],
      machineReplaced: false,
      factoryReplaced: false,
    },
    diagnostics: [],
    readiness: {
      canRun: false,
      unmappedRoles: [],
      missingAdapters: [],
      missingCheckouts: [],
      other: [],
    },
  };
}

export function factoryLive(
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
  const titles = new Map<string, { title: string; status: TaskStatus }>();
  const positions: MapTaskPositionView[] = [];
  for (const task of store.listTasks()) {
    titles.set(task.id, {
      title: titleOf(task.request),
      status: task.status as TaskStatus,
    });
    const facts = index.task(task.id);
    if (
      facts.stage === undefined ||
      !UNFINISHED.includes(task.status as TaskStatusName)
    )
      continue;
    const position: MapTaskPositionView = {
      id: task.id,
      title: titleOf(task.request),
      status: task.status as TaskStatus,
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
    response.stages[name] = { here: here[name] ?? 0, entries };
  for (const [name, count] of Object.entries(here))
    response.stages[name] ??= { here: count, entries: 0 };
  response.positions = positions;
  if (stage !== null && stage !== "") {
    response.visits = (index.stages.recent[stage] ?? []).map(
      (visit): MapVisitView => {
        const task = titles.get(visit.taskId);
        return {
          taskId: visit.taskId,
          title: task?.title ?? "",
          status: task?.status ?? "queued",
          visit: visit.visit,
          at: visit.at,
        };
      },
    );
  }
  return response;
}

export const routes: Route[] = [
  { pattern: /^\/api\/factory$/, handle: ({ ctx }) => firstMap(ctx) },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)$/,
    handle: ({ ctx, params }) =>
      factoryMap(ctx, entry(ctx, params["id"] ?? "")),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/live$/,
    handle: ({ ctx, params, url }) =>
      factoryLive(ctx, params["id"] ?? "", url.searchParams.get("stage")),
  },
];
