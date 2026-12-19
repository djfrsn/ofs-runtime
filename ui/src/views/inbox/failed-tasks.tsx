/**
 * The failed tasks of every factory, most recent failure first, each with its exact
 * `ofs retry` command and the note that only a person runs it. The inbox response does not carry
 * them; the overview's does, so this part reads `/api/overview`.
 */
import type { FailedTaskView } from "../../../../src/ui/server/api-types.ts";
import { age } from "../../format.ts";
import { ErrorBox } from "../../kit/alert.tsx";
import { CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { RetryCommand } from "../shared/retry-command.tsx";

function FailedRow(props: {
  readonly task: FailedTaskView;
  readonly now: string;
}) {
  const { task } = props;
  return (
    <li
      data-slot="failed-task"
      className="frame-t border-line px-md py-xs first:border-t-0"
    >
      <div className="flex flex-wrap items-center gap-x-md gap-y-3xs">
        <StatusBadge status="failed" />
        <a href={`#/task/${encodeURIComponent(task.id)}`} className="font-mono">
          {task.id}
        </a>
        <span className="text-muted">{task.factory.name}</span>
        <span className="min-w-0 flex-[1_1_12rem] break-words">
          {task.title}
        </span>
        <span className="min-w-0 flex-[1_1_10rem] break-words text-ink-2">
          {task.failureReason ?? "no reason recorded"}
        </span>
        {task.since === undefined ? null : (
          <span className="whitespace-nowrap text-muted">
            {`${age(task.since, props.now)} ago`}
          </span>
        )}
      </div>
      <RetryCommand taskId={task.id} />
    </li>
  );
}

export function FailedTasks(props: {
  readonly failed: readonly FailedTaskView[] | null;
  readonly error: string | null;
  readonly now: string;
}) {
  const failed = props.failed ?? [];
  return (
    <section aria-labelledby="inbox-failed-title" data-slot="failed">
      <SectionTitle id="inbox-failed-title">
        Failed tasks
        <CountBadge count={failed.length} what="failed tasks" />
      </SectionTitle>
      {props.error === null ? null : (
        <ErrorBox
          title="The failed tasks could not be loaded"
          message={props.error}
        />
      )}
      {props.failed === null || failed.length > 0 ? null : (
        <p className="m-0 text-muted">No task has failed.</p>
      )}
      {failed.length > 0 ? (
        <ul
          aria-labelledby="inbox-failed-title"
          data-slot="failed-list"
          className="m-0 list-none rounded-card frame border-line bg-surface p-0"
        >
          {failed.map((task) => (
            <FailedRow key={task.id} task={task} now={props.now} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
