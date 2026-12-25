/** Whom a message to a made-up task would go to, as the server says it by the rule of `ofs say`. */
import type { Made } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";
import type {
  TaskMessagesResponse,
  TaskMessageView,
} from "../../../../src/ui/server/api/messages-types.ts";

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** Its messages, and whom one sent now would go to: the last worker, while the task goes on. */
export function messagesOf(
  { id, status, stageVisits }: TaskDetailView,
  messages: readonly TaskMessageView[] = [],
): TaskMessagesResponse {
  const to = stageVisits.findLast(({ worker }) => worker !== undefined)?.worker;
  return {
    messages: [...messages],
    reply: ENDED.has(status)
      ? {
          refused: `task ${id} is already ${status}: only a task that has not ended takes a message`,
        }
      : to === undefined
        ? {
            refused: `no agent has started a stage of task ${id} yet: name the worker the message is for with --to <worker>`,
          }
        : { to },
  };
}

/** The same on a server of an older version: no read of a task's messages, none of the steps ahead. */
export const older = ({ at, answers }: Made): Made => ({
  at,
  answers: new Map(
    [...answers].filter(
      ([path]) => !path.endsWith("/messages") && !path.endsWith("/steps-ahead"),
    ),
  ),
});
