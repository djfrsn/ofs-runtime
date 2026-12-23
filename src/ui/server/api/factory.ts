/**
 * The factory map:
 *
 *   GET /api/factory/<id>        the blueprint, the workers, what `extends` resolved to, the
 *                                diagnostics, and whether this machine can run the factory
 *   GET /api/factory/<id>/live   where each unfinished task is, and for each stage the entries
 *                                into it and the tasks that entered it
 *                                (`?stage=<name>` adds that stage's recent entries)
 *   GET /api/factory/<id>/triggers               its poll triggers, their last poll and next
 *                                                due time (`ofs triggers --factory`)
 *   GET /api/factory/<id>/triggers/<automation>  that trigger's polls, newest first
 *                                                (`?limit=`, default 20; `ofs triggers <a>`)
 *   GET /api/factory/<id>/files and /file        the factory's own files (`files.ts`)
 *
 * The map comes from the factory's files (`factory-map.ts`); the live layer comes from the event
 * log through the per-factory index, so a new event moves it without a reload.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { countByStage, type TaskStatusName } from "../../../numbers/index.js";
import {
  listTriggers,
  NoSuchTriggerError,
  triggerPolls,
  type TriggerPollsOptions,
} from "../../../runtime/trigger-view.js";
import type {
  FactoryLiveResponse,
  FactoryMapResponse,
  FactoryTriggersResponse,
  TriggerPollsResponse,
  MapTaskPositionView,
  MapVisitView,
  TaskStatus,
} from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { factoryMap } from "../factory-map.js";
import { routes as fileRoutes } from "./files.js";
import { HttpError } from "../http.js";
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
  const titles = new Map<string, { title: string; status: TaskStatus }>();
  const positions: MapTaskPositionView[] = [];
  for (const task of store.listTasks()) {
    titles.set(task.id, {
      title: titleOf(task.request),
      status: task.status,
    });
    const facts = index.task(task.id);
    if (facts.stage === undefined || !UNFINISHED.includes(task.status))
      continue;
    const position: MapTaskPositionView = {
      id: task.id,
      title: titleOf(task.request),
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

/** The factory's poll triggers, as `ofs triggers --factory <f>` reads them. */
async function factoryTriggers(
  ctx: UiContext,
  id: string,
): Promise<FactoryTriggersResponse> {
  const view = await listTriggers(ctx.home, entry(ctx, id));
  const [only] = view.factories;
  const response: FactoryTriggersResponse = {
    now: view.now,
    polling: view.polling,
    factory: only?.factory ?? { id, name: "" },
    triggers: only?.triggers ?? [],
  };
  if (only?.problem !== undefined) response.problem = only.problem;
  return response;
}

/** One trigger's last polls, newest first, as `ofs triggers <automation>` reads them. */
async function triggerPollsOf(
  ctx: UiContext,
  id: string,
  automation: string,
  limitText: string | null,
): Promise<TriggerPollsResponse> {
  const options: TriggerPollsOptions = { only: entry(ctx, id) };
  if (limitText !== null) {
    const limit = Number(limitText);
    if (!/^\d+$/.test(limitText) || limit < 1)
      throw new HttpError(400, "limit is a whole number of at least 1");
    options.limit = limit;
  }
  try {
    return await triggerPolls(ctx.home, automation, options);
  } catch (error) {
    if (error instanceof NoSuchTriggerError)
      throw new HttpError(404, error.message);
    throw error;
  }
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
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/triggers$/,
    handle: ({ ctx, params }) => factoryTriggers(ctx, params["id"] ?? ""),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/triggers\/(?<automation>[^/]+)$/,
    handle: ({ ctx, params, url }) =>
      triggerPollsOf(
        ctx,
        params["id"] ?? "",
        decodeURIComponent(params["automation"] ?? ""),
        url.searchParams.get("limit"),
      ),
  },
  ...fileRoutes,
];
