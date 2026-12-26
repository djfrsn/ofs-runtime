/**
 * The route registry of the control room's server. Every route is a GET. A view's data routes
 * live in `api/<view>.ts`, which exports `routes`; add the module's list to `ROUTES` below.
 * (The page, its assets and the live stream are served by `src/app/server/server.ts` itself.)
 */
import type { ServerResponse } from "node:http";
import type { UiContext } from "./context.js";
import { routes as overviewRoutes } from "./api/overview.js";
import { routes as tasksRoutes } from "./api/tasks.js";
import { routes as taskRoutes } from "./api/task.js";
import { routes as taskNowRoutes } from "./api/task-now.js";
import { routes as elapsedRoutes } from "./api/elapsed.js";
import { routes as documentRoutes } from "./api/documents.js";
import { routes as inboxRoutes } from "./api/inbox.js";
import { routes as factoryRoutes } from "./api/factory.js";
import { routes as workerIconRoutes } from "./api/worker-icon.js";
import { routes as numbersRoutes } from "./api/numbers.js";
import { routes as measureRoutes } from "./api/measure.js";
import { routes as spendRoutes } from "./api/spend.js";
import { routes as improveRoutes } from "./api/improve.js";
import { routes as complaintRoutes } from "./api/complaints.js";
import { routes as frameRoutes } from "./api/frame.js";
import { routes as doctorRoutes } from "./api/doctor.js";
import { routes as closedGateRoutes } from "./api/closed-gates.js";
import { routes as blockedRoutes } from "./api/blocked.js";
import { routes as runUntilRoutes } from "./api/run-until.js";
import { routes as messageRoutes } from "./api/messages.js";
import { routes as reopenRoutes } from "./api/reopen.js";
import { routes as benchEstimateRoutes } from "./api/bench-estimate.js";
import { routes as benchRunRoutes } from "./api/bench-runs.js";
import { routes as benchSourceRoutes } from "./api/bench-source.js";
import { routes as benchTrialRoutes } from "./api/bench-trial.js";
import { routes as labelWalkRoutes } from "./api/label-walk.js";
import { routes as evidenceRoutes } from "./api/evidence.js";
import { routes as courseRoutes } from "./api/course.js";
import { routes as commitRoutes } from "./api/commits.js";
import { routes as pullRequestRoutes } from "./api/pull-requests.js";
import { routes as reviewsRoutes } from "./api/reviews.js";
import { routes as visitRoutes } from "./api/visit.js";
import { routes as activityRoutes } from "./api/visit-activity.js";
import { routes as conversationRoutes } from "./api/conversation.js";
import { routes as contributionRoutes } from "./api/contributions.js";
import { routes as pluginMeasureRoutes } from "./api/plugin-measures.js";
import { routes as automationsRoutes } from "./api/automations.js";
import { routes as factorySourceRoutes } from "./api/factory-source.js";
import { routes as factoryChangeRoutes } from "./api/factory-change.js";
import { routes as landingRoutes } from "./api/landing.js";
import { routes as poolRoutes } from "./api/pool.js";
import { routes as runnerRoutes } from "./api/runner.js";
import { routes as slotsRoutes } from "./api/slots.js";
import { routes as reviewPageRoutes } from "./api/review-page.js";
import { routes as editorRoutes } from "./api/editor.js";
import { routes as taskCheckpointRoutes } from "./api/task-checkpoints.js";
import { routes as factoryCheckpointRoutes } from "./api/factory-checkpoints.js";
import { routes as fileChangeRoutes } from "./api/file-change.js";
import { routes as stepsAheadRoutes } from "./api/steps-ahead.js";
import { routes as headlineRoutes } from "./api/headlines.js";
import { routes as loopFormRoutes } from "./api/loop-form.js";
import { routes as branchRoutes } from "./api/branches.js";
import { routes as planRoutes } from "./plans/route.js";
import { routes as queueRoutes } from "./queue/route.js";

interface RouteRequest {
  ctx: UiContext;
  url: URL;
  /** Named groups of the route's pattern. */
  params: Record<string, string>;
  res: ServerResponse;
}

/** A response body to send as JSON, or `undefined` when the route wrote the response itself. */
type RouteAnswer = object | undefined;

export interface Route {
  /**
   * Matched against the URL path (anchored). Named groups become `params`.
   */
  pattern: RegExp;
  /**
   * Returns a value to send as JSON, or `undefined` when it wrote the response itself. A promise
   * is awaited (the Blueprint reads and resolves the factory's files).
   */
  handle(request: RouteRequest): RouteAnswer | Promise<RouteAnswer>;
}

/** Every data route. To add a view's routes: one import above and one entry here. */
const ROUTES: readonly Route[] = [
  ...overviewRoutes,
  ...tasksRoutes,
  ...taskRoutes,
  ...taskNowRoutes,
  ...elapsedRoutes,
  ...documentRoutes,
  ...inboxRoutes,
  ...factoryRoutes,
  ...workerIconRoutes,
  ...numbersRoutes,
  ...measureRoutes,
  ...spendRoutes,
  ...improveRoutes,
  ...complaintRoutes,
  ...frameRoutes,
  ...doctorRoutes,
  ...closedGateRoutes,
  ...blockedRoutes,
  ...messageRoutes,
  ...reopenRoutes,
  ...benchEstimateRoutes,
  ...benchRunRoutes,
  ...benchSourceRoutes,
  ...benchTrialRoutes,
  ...labelWalkRoutes,
  ...evidenceRoutes,
  ...courseRoutes,
  ...pullRequestRoutes,
  ...reviewsRoutes,
  ...visitRoutes,
  ...activityRoutes,
  ...conversationRoutes,
  ...contributionRoutes,
  ...pluginMeasureRoutes,
  ...automationsRoutes,
  ...landingRoutes,
  ...factorySourceRoutes,
  ...factoryChangeRoutes,
  ...poolRoutes,
  ...runnerRoutes,
  ...slotsRoutes,
  ...runUntilRoutes,
  ...commitRoutes,
  ...reviewPageRoutes,
  ...editorRoutes,
  ...taskCheckpointRoutes,
  ...factoryCheckpointRoutes,
  ...fileChangeRoutes,
  ...stepsAheadRoutes,
  ...headlineRoutes,
  ...loopFormRoutes,
  ...branchRoutes,
  ...planRoutes,
  ...queueRoutes,
];

export function matchRoute(
  path: string,
): { route: Route; params: Record<string, string> } | undefined {
  for (const route of ROUTES) {
    const m = route.pattern.exec(path);
    if (m) return { route, params: { ...m.groups } };
  }
  return undefined;
}
