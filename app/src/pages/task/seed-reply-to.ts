/** Whom a message to a made-up task would go to, as the server says it by the rule of `ofs say`. */
import type { Made } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";
import type {
  TaskMessagesResponse,
  TaskMessageView,
  TaskWorkerView,
} from "../../../../src/ui/server/api/messages-types.ts";
import { MAP } from "./seed-map.ts";

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** What each made-up worker runs on; any other runs on the first of them. */
const RUNS_ON = new Map([
  ["review-worker", { adapter: "codex", model: "gpt-5.6-sol" }],
  ["deliver-worker", { adapter: "claude-code", model: "claude-haiku-5-5" }],
]);

/** The workers of the made-up factory, and what each did in the visits of the task. */
const workersOf = ({
  stageVisits,
  turnInProgress,
}: TaskDetailView): TaskWorkerView[] =>
  MAP.blueprint.stages
    .filter(({ kind }) => kind === "leaf")
    .map(({ name: stage, worker: name }): TaskWorkerView => {
      const last = stageVisits.findLast((visit) => visit.worker === name);
      // As the server has it: a turn runs only while its runner holds the task.
      const working =
        turnInProgress?.worker === name && turnInProgress.runtimeAlive;
      const at = last?.endedAt ?? last?.startedAt;
      return {
        name,
        stages: [stage],
        ...(RUNS_ON.get(name) ?? {
          adapter: "claude-code",
          model: "claude-opus-5-6",
        }),
        state: working ? "working" : at === undefined ? "not-started" : "idle",
        ...(!working && at !== undefined && { lastWorkedAt: at }),
        takesMessageInTurn: true,
      };
    });

/** Its messages, and whom one sent now would go to: the last worker, while the task goes on. */
export function messagesOf(
  view: TaskDetailView,
  messages: readonly TaskMessageView[] = [],
): TaskMessagesResponse {
  const { id, status, stageVisits } = view;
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
    workers: workersOf(view),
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
