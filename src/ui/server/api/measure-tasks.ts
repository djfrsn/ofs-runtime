/** What `GET /api/measure` says of the tasks behind the verdicts of the factory it was asked for. */
import type { RegisteredFactory } from "../../../registry/config.js";
import { storedLabels } from "../../../runtime/records.js";
import type { ScorerRowView } from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { markOf, scoredOf } from "../measure-index.js";
import { startOfDay } from "../../../numbers/index.js";

/** Gives each verdict shown what its task is called, where the task is on record. */
export function titled(
  ctx: UiContext,
  entry: RegisteredFactory,
  row: ScorerRowView,
): void {
  const store = ctx.home.tryStore(entry);
  if (!store) return;
  for (const verdict of row.grades?.last ?? []) {
    const request = store.getTask(verdict.taskId)?.request;
    if (request === undefined) continue;
    verdict.title = titleOf(request);
    Object.assign(verdict, storedLabels(store, verdict.taskId));
  }
}

/** The weeks of the factory that was asked for: the tasks scored in each, over every scorer. */
export function tasksScored(ctx: UiContext, asked: string | undefined) {
  const entry = ctx.home.registered().find((one) => one.id === asked);
  if (entry === undefined || !ctx.home.tryStore(entry)) return undefined;
  const today = startOfDay(ctx.now(), ctx.offsetMinutes());
  const marks = [...ctx.scores(entry).scorers.values()].flatMap(({ given }) =>
    given.map(({ verdict }) => markOf(verdict)),
  );
  return scoredOf(marks, today);
}
