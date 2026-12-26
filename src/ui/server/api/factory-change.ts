/**
 * `GET /api/task/<id>/factory-change`: the files of the factory that changed since an unfinished
 * task was given its copy of them (`src/runtime/factory-change.ts`). It writes nothing, and names
 * no folder of this machine.
 */
import { TERMINAL_STATUSES } from "../../../exec/store.js";
import { taskFactoryChange } from "../../../runtime/present-factory.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import type { TaskFactoryChangeResponse } from "./factory-change-types.js";
import { findTask } from "./task.js";

async function changeOf(
  ctx: UiContext,
  taskId: string,
): Promise<TaskFactoryChangeResponse> {
  const found = findTask(ctx, taskId);
  if (TERMINAL_STATUSES.includes(found.task.status)) return { files: [] };
  const files = await taskFactoryChange(ctx.home, found);
  const told = (text: string | null) =>
    text === null
      ? null
      : text
          .replaceAll(found.entry.path, ".")
          .replaceAll(ctx.home.home, "$OFS_HOME");
  return {
    files: files.map(({ path, kind, before, after }) =>
      before === undefined || after === undefined
        ? { path, kind }
        : { path, kind, before: told(before), after: told(after) },
    ),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/factory-change$/,
    handle: ({ ctx, params }) => changeOf(ctx, params["task"] ?? ""),
  },
];
