/**
 * The messages sent to a task's workers, what became of each, whom one sent now would go to, and
 * the workers there are: `GET /api/task/<id>/messages`. The messages are those `ofs show` lists
 * (`src/exec/message-log.ts`), and whether the task takes one is the rule `ofs say` holds a
 * message to (`src/exec/message-rule.ts`). Sending one is an act, not of this server.
 */
import { doneByText } from "../../../exec/answerer.js";
import { messageThread } from "../../../exec/message-ahead.js";
import type { ThreadEntry } from "../../../exec/message-log.js";
import { recipientOf } from "../../../exec/message-rule.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../../../exec/store.js";
import {
  runningTurnOf,
  type RunningTurn,
} from "../../../exec/times-running.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import { workersOf } from "./message-workers.js";
import type {
  TaskMessagesResponse,
  TaskMessageView,
} from "./messages-types.js";
import { findTask } from "./task.js";

/** The turn that runs now, with the messages its agent has, as its runner recorded it. */
const turnNow = (store: Store, taskId: string): RunningTurn | undefined =>
  runningTurnOf(store.leaseOwner(taskId), store.liveTurns(taskId), store.now());

function stateOf(
  deliveredAt: string | undefined,
  ended: boolean,
): NonNullable<TaskMessageView["state"]> {
  if (deliveredAt !== undefined) return "delivered";
  return ended ? "never-delivered" : "waiting";
}

/** A message of the thread as the page is given it; a turn is none. */
function messageOf(
  entry: ThreadEntry,
  held: ReadonlySet<string>,
  ended: boolean,
): TaskMessageView[] {
  if (entry.kind !== "message") return [];
  const { id, to, text, way, at, by, actor, delegate } = entry;
  const { deliveredAt, duringTurn, noTurnAhead } = entry;
  return [
    {
      id,
      to,
      text,
      sentAt: at,
      // A delegate is named with the person it acted for; a person by the name they have here.
      from: delegate === undefined ? (actor?.name ?? by) : doneByText(entry),
      ...(way !== undefined && { way }),
      ...(deliveredAt !== undefined && { deliveredAt }),
      ...(duringTurn && { duringTurn }),
      ...(deliveredAt === undefined && held.has(id) && { inTurn: true }),
      ...(noTurnAhead && { noTurnAhead }),
      state: stateOf(deliveredAt, ended),
    },
  ];
}

function messagesOf(
  ctx: UiContext,
  store: Store,
  task: TaskRecord,
): TaskMessagesResponse {
  const to = recipientOf(store, task);
  const running = turnNow(store, task.id);
  const held = new Set(running?.messages);
  const ended = TERMINAL_STATUSES.includes(task.status);
  const workers = workersOf(ctx, store, task.id, running);
  return {
    messages: (messageThread(store, task.id) ?? []).flatMap((entry) =>
      messageOf(entry, held, ended),
    ),
    reply: "refused" in to ? to : { to: to.worker },
    ...(workers !== undefined && { workers }),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/messages$/,
    handle: ({ ctx, params }): TaskMessagesResponse => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      // One snapshot: a turn that ends meanwhile is running or in the log, not both and not neither.
      return store.snapshot(() =>
        messagesOf(ctx, store, store.getTask(task.id) ?? task),
      );
    },
  },
];
