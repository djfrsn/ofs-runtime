/** A task that waits for a runner to be started, and what its page says of that. */
import { PAUSED, queuedFor } from "../../data/doing.ts";
import { pauseOf } from "../../data/held-words.ts";
import { isPaused } from "../../data/under-way.ts";
import { Strip } from "../../kit/record.tsx";
import { StartRunner } from "../../shell/runner-acts.tsx";
import type { TaskData } from "./reads.ts";

/** Nothing works on it, or will, until a runner is started. */
export const lacksRunner = (task: TaskData) =>
  isPaused(task) ||
  (task.status === "queued" &&
    !task.runtimeAlive &&
    pauseOf(task) === undefined);

/** What stands over the page of such a task, with the way to start a runner. */
export const NoRunner = ({ task }: { readonly task: TaskData }) => (
  <Strip
    {...(isPaused(task)
      ? {
          label: "Runner stopped",
          title: PAUSED.word,
          text: PAUSED.detail,
        }
      : {
          label: queuedFor(false),
          title: "Queued",
          text: queuedFor(false),
        })}
    action={<StartRunner look="primary" />}
  />
);
