/**
 * `GET /api/task/<id>/elapsed`: where a task's time went, stretch by stretch: its stage visits in
 * order, the attempts of each, and the stretches of each attempt. It is the report of
 * `ofs show <task> --times` (`src/exec/times.ts`) with nothing worked out again, so the two agree.
 *
 * Only work and waits that go on say more from one read to the next, so a page asks again when the
 * live stream names the task, as it does for its other reads.
 */
import { GROUP_OF } from "../../../exec/stretches.js";
import type { VisitTimes } from "../../../exec/times.js";
import { readTaskTimes } from "../../../runtime/read.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import type { TaskElapsedResponse, VisitElapsedView } from "./elapsed-types.js";
import { findTask } from "./task.js";

function visitView(times: VisitTimes): VisitElapsedView {
  const { stage, visit, wallMs, attempts } = times;
  return {
    ...(stage !== undefined && { stage }),
    ...(visit !== undefined && { visit }),
    ms: wallMs,
    attempts: attempts.map(({ attempt, ms, stretches }) => ({
      attempt,
      ms,
      stretches: stretches.map((one) => ({
        kind: one.kind,
        group: GROUP_OF[one.kind],
        start: one.start,
        ...(one.ms !== undefined && { ms: one.ms }),
      })),
    })),
  };
}

function elapsed(ctx: UiContext, taskId: string): TaskElapsedResponse {
  const { task } = findTask(ctx, taskId);
  const times = readTaskTimes(ctx.home, task.id);
  const { startedAt, reportedAt, beforeFirstStage, visits } = times;
  const before = beforeFirstStage.attempts.some(
    ({ stretches }) => stretches.length > 0,
  );
  return {
    now: reportedAt ?? ctx.nowIso(),
    ...(startedAt !== undefined && { startedAt }),
    ms: times.task.wallMs,
    running: reportedAt !== undefined,
    visits: [...(before ? [beforeFirstStage] : []), ...visits].map(visitView),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/elapsed$/,
    handle: ({ ctx, params }) => elapsed(ctx, params["task"] ?? ""),
  },
];
