/**
 * `GET /api/task/<id>/now`: what happens in one task at this moment. The list says it of every open
 * task when it is read; a card that is open and the page of a task ask here while a turn goes on,
 * of which the log says nothing before it ends.
 */
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import { doingOf, momentOf } from "./doing.js";
import type { TaskNowResponse } from "./doing-types.js";
import { asItRuns } from "./run-times.js";
import { findTask } from "./task.js";

function taskNow(ctx: UiContext, taskId: string): TaskNowResponse {
  const { entry, store, task: kept } = findTask(ctx, taskId);
  const task = asItRuns(store, kept);
  const index = ctx.index(entry);
  const { statusSince } = index.task(taskId);
  const moment = momentOf(ctx);
  const doing = doingOf({ store, task, index, moment, now: ctx.now() });
  return {
    now: ctx.nowIso(),
    status: task.status,
    ...(statusSince !== undefined && { statusSince }),
    ...(doing !== undefined && { doing }),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/now$/,
    handle: ({ ctx, params }) => taskNow(ctx, params["task"] ?? ""),
  },
];
