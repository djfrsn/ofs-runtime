/**
 * The reviews of a task as one page: `GET /api/task/<id>/review`. It is the document a delivery
 * may publish with the pull request (`src/deliver/review-html.ts`): every round of every review
 * stage with its verdict and its findings, written from the task's log alone at the time it is
 * asked for. Nothing of it is stored, so it is never older than the log.
 *
 * It is served the way the evidence sheet is, as a document of its own under the sheet's policy:
 * it holds no script, loads nothing, and names no folder of this machine. A task whose log holds
 * no review round (none was made, or each was skipped) has no such page: 404.
 */
import { reviewDocument } from "../../../deliver/review-html.js";
import { HttpError, sendSheet } from "../http.js";
import type { Route } from "../routes.js";
import { findTask } from "./task.js";

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/review$/,
    handle: ({ ctx, params, res }) => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      const page = reviewDocument(store.events(task.id), task.id);
      if (page === undefined)
        throw new HttpError(
          404,
          "this task has no review round, so it has no page of its reviews",
        );
      sendSheet(res, page);
      return undefined;
    },
  },
];
