/**
 * `GET /api/spend`: what the agents' turns of one factory cost over a time range, by week and by
 * model, with the scorers' turns apart; and what a completed task and a merged pull request cost.
 *
 * Every number comes from `src/numbers/spend-report.ts`; this route only chooses the range, the
 * factory and the filters, and sends the definitions along so the page words none of its own.
 *
 *   ?factory=<id>             (required: the report is of one factory)
 *   ?range=today|7d|30d|90d|all   (default 7d)
 *   ?worker=<name>            (default: the tasks of every worker)
 *   ?automation=<name>        (default: every task, however it was started)
 */
import {
  previousRangeOf,
  rangeOf,
  SPEND_DEFINITIONS,
  spendReport,
  terminalAt,
  type SpendTask,
  type TaskNumbers,
} from "../../../numbers/index.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import {
  factoryParam,
  narrowedBy,
  rangeParam,
  rangeViewOf,
} from "./numbers.js";
import { pullOf } from "./named-pulls.js";
import type { SpendResponse } from "./spend-types.js";

/** What the report takes of a task: its folded spend, and how and when the numbers say it ended. */
function spendTask(
  folded: SpendTask["spend"],
  numbers: TaskNumbers | undefined,
): SpendTask {
  const task: SpendTask = { spend: folded, visits: numbers?.visits ?? {} };
  const at = numbers === undefined ? undefined : terminalAt(numbers);
  if (at !== undefined && numbers?.status !== undefined)
    task.ended = { status: numbers.status, at };
  return task;
}

function spend(ctx: UiContext, url: URL): SpendResponse {
  const kind = rangeParam(url);
  const factoryId = factoryParam(ctx, url);
  if (factoryId === null) throw new HttpError(400, "factory is required");
  const now = ctx.now();
  const offsetMinutes = ctx.offsetMinutes();
  const range = rangeOf(kind, now, offsetMinutes);

  // A factory registered but never run, or one whose store cannot be read, has no task here.
  const entry = ctx.home.factories().find(({ id }) => id === factoryId);
  const numbers = entry === undefined ? undefined : ctx.numbers(entry).tasks;
  const folded =
    entry === undefined ? [] : [...ctx.spend(entry).tasks.values()];
  // Narrowed as the numbers are, by what the numbers say of each task.
  const { keeps, said } = narrowedBy(url, [...(numbers?.values() ?? [])]);
  const tasks = folded
    .filter(({ taskId }) => keeps(numbers?.get(taskId)))
    .map((task) => spendTask(task, numbers?.get(task.taskId)));

  const previous = previousRangeOf(kind, now, offsetMinutes);
  const index = entry === undefined ? undefined : ctx.index(entry);
  const { weeks, expensive, ...report } = spendReport(tasks, {
    range,
    now,
    offsetMinutes,
    ...(previous !== undefined && { previous }),
  });
  const response: SpendResponse = {
    now: ctx.nowIso(),
    range: rangeViewOf(kind, range),
    factory: factoryId,
    ...said,
    ...report,
    weeks: weeks.map((week) => ({
      ...week,
      // The day as the server's zone has it, which the instant alone does not say.
      from: new Date(week.from + offsetMinutes * 60_000)
        .toISOString()
        .slice(0, 10),
    })),
    expensive: expensive.map((row) => ({
      ...row,
      ...(index && pullOf(ctx, index, row.taskId)),
    })),
    definitions: { ...SPEND_DEFINITIONS },
  };
  const problem = ctx.home
    .problems()
    .find(({ entry: failed }) => failed.id === factoryId)?.problem;
  if (problem !== undefined && problem.kind !== "missing")
    response.unreadable = { kind: problem.kind, message: problem.message };
  return response;
}

export const routes: Route[] = [
  { pattern: /^\/api\/spend$/, handle: ({ ctx, url }) => spend(ctx, url) },
];
