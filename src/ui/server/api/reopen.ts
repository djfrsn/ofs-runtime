/**
 * What opening an ended task again would do, before a person does it: `GET /api/task/<id>/reopen`,
 * with `?worker=` for the worker a message is for or `?from=` for a stage. It is the plan
 * `ofs reopen` is held to (`src/exec/reopen-plan.ts`), so what it refuses is refused here in the
 * same words. Opening the task is an act, not of this server.
 */
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { DELIVER_LOG_TYPES, taskDelivery } from "../../../deliver/state.js";
import { factoryDefaults, stageSettings } from "../../../exec/config.js";
import { onlyOnRequest } from "../../../exec/edge-gate.js";
import { FactoryCopyError, taskFactory } from "../../../exec/factory-copy.js";
import { BlueprintIndex } from "../../../exec/graph.js";
import { taskWorkspacePath } from "../../../exec/home.js";
import {
  type NotReopened,
  planReopen,
  type ReopenPlan,
  undecidedPull,
} from "../../../exec/reopen-plan.js";
import { workEvents } from "../../../exec/rounds.js";
import type { Store, TaskRecord } from "../../../exec/store.js";
import { taskCreatedBranch } from "../../../exec/task-branch.js";
import type { EffectiveFactory } from "../../../model/types.js";
import { stageGone } from "../../../runtime/present-factory.js";
import type { Route } from "../routes.js";
import { findTask } from "./task.js";
import type { ReopenStepView, ReopenView } from "./thread-types.js";

/** What opening the task again would do, or why it cannot be. */
type ReopenResponse = { reopen: ReopenView } | NotReopened;

/** The stages that run again with their gates, the one the round begins at first. */
function stepsOf(
  graph: BlueprintIndex,
  { from, again }: ReopenPlan,
): ReopenStepView[] {
  return [from, ...again.filter((name) => name !== from)].flatMap((name) => [
    { name, kind: "stage", ...(name === from && { visit: 1 }) },
    ...graph
      .stage(name)
      .gates.filter((gate) => !onlyOnRequest(gate))
      .map((gate) => ({ name: gate.name, kind: "gate" as const })),
  ]);
}

/** What the round goes on with: its branch and pull request only while the change has not landed. */
function keptOf(
  store: Store,
  task: TaskRecord,
  { branch: fresh }: ReopenPlan,
): ReopenView["kept"] {
  const { id: taskId } = task;
  const kept: ReopenView["kept"] = {};
  const { workspaces } = store.paths;
  if (existsSync(taskWorkspacePath(store.paths, taskId)))
    kept.worktree = `${basename(workspaces)}/${taskId}`;
  if (fresh !== undefined) return kept;
  const events = workEvents(store, taskId, DELIVER_LOG_TYPES);
  const branch = taskCreatedBranch(events);
  if (branch !== undefined) kept.branch = branch;
  const pull = taskDelivery(events);
  if (pull !== undefined) kept.pullRequest = pull.number;
  if (undecidedPull(store, task) !== undefined) kept.unlessMerged = true;
  return kept;
}

function viewOf(
  store: Store,
  task: TaskRecord,
  factory: EffectiveFactory,
  asked: { from?: string; worker?: string },
): ReopenResponse {
  const graph = BlueprintIndex.of(factory);
  const plan = planReopen(store, graph, task.id, asked);
  if ("refused" in plan) return plan;
  const stage = graph.stage(plan.from);
  return {
    reopen: {
      stage: plan.from,
      worker: stage.kind === "scope" ? stage.scope.worker : stage.worker,
      visit: 1,
      maxVisits: stageSettings(stage, factoryDefaults(factory)).maxVisits,
      runsAgain: stepsOf(graph, plan),
      kept: keptOf(store, task, plan),
    },
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/reopen$/,
    handle: async ({ ctx, params, url }): Promise<ReopenResponse> => {
      const found = findTask(ctx, params["task"] ?? "");
      const { entry, store, task } = found;
      const from = url.searchParams.get("from");
      const worker = url.searchParams.get("worker");
      const asked = {
        ...(from !== null && { from }),
        ...(worker !== null && { worker }),
      };
      try {
        const { factory } = taskFactory(store, task.id, entry.path);
        const view = store.snapshot(() => viewOf(store, task, factory, asked));
        if ("refused" in view) return view;
        const gone = await stageGone(ctx.home, found, view.reopen.stage);
        return gone === undefined ? view : { refused: gone };
      } catch (error) {
        if (error instanceof FactoryCopyError)
          return { refused: error.message };
        throw error;
      }
    },
  },
];
