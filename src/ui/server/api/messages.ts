/**
 * The messages sent to a task's workers, and whom one sent now would go to:
 * `GET /api/task/<id>/messages`. The messages are those `ofs show` lists
 * (`src/exec/message-log.ts`), and whether the task takes one is the rule `ofs say` holds a
 * message to (`src/exec/message-rule.ts`). Sending one is an act, not of this server.
 */
import { doneByText } from "../../../exec/answerer.js";
import { type ThreadEntry, taskThread } from "../../../exec/message-log.js";
import { recipientOf } from "../../../exec/message-rule.js";
import type { Route } from "../routes.js";
import type {
  TaskMessagesResponse,
  TaskMessageView,
} from "./messages-types.js";
import { findTask } from "./task.js";

/** A message of the thread as the page is given it; a turn is none. */
function messageOf(entry: ThreadEntry): TaskMessageView[] {
  if (entry.kind !== "message") return [];
  const { id, to, text, at, by, actor, delegate } = entry;
  const { deliveredAt, duringTurn } = entry;
  return [
    {
      id,
      to,
      text,
      sentAt: at,
      // A delegate is named with the person it acted for; a person by the name they have here.
      from: delegate === undefined ? (actor?.name ?? by) : doneByText(entry),
      ...(deliveredAt !== undefined && { deliveredAt }),
      ...(duringTurn && { duringTurn }),
    },
  ];
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/messages$/,
    handle: ({ ctx, params }): TaskMessagesResponse => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      const to = recipientOf(store, task);
      return {
        messages: (taskThread(store, task.id) ?? []).flatMap(messageOf),
        reply: "refused" in to ? to : { to: to.worker },
      };
    },
  },
];
