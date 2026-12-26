/**
 * The open gates that block a task: its worker asked for them in the middle of its work, because it
 * needs a decision before it can go on (`blocked-gates.ts`): `GET /api/task/<id>/blocked`.
 */
import type { Route } from "../routes.js";
import { blockingGates } from "./blocked-gates.js";
import type { TaskBlockedResponse } from "./blocked-types.js";
import { findTask } from "./task.js";

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/blocked$/,
    handle: ({ ctx, params }): TaskBlockedResponse => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      return { gates: blockingGates(store, task.id).map(({ id }) => id) };
    },
  },
];
