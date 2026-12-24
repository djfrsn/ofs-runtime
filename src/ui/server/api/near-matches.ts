/** The near matches of one factory that wait for an answer, for `GET /api/inbox`. */
import { waitingNearMatch } from "../../../exec/resolution.js";
import type { Store } from "../../../exec/store.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { storedLabels } from "../../../runtime/records.js";
import { titleOf } from "../context.js";
import type { WaitingNearMatchView } from "./inbox-history-types.js";

export function waitingNearMatches(
  entry: RegisteredFactory,
  store: Store,
): WaitingNearMatchView[] {
  const ended = [
    ...store.listTasks({ status: "failed" }),
    ...store.listTasks({ status: "cancelled" }),
  ];
  return ended.flatMap((task): WaitingNearMatchView[] => {
    const nearMatch = waitingNearMatch(store, task);
    if (nearMatch === undefined) return [];
    return [
      {
        factory: { id: entry.id, name: entry.name },
        taskId: task.id,
        ...storedLabels(store, task.id),
        taskTitle: titleOf(task.request),
        status: task.status,
        nearMatch,
      },
    ];
  });
}
