/**
 * "Needs you": every open gate, oldest first, then the failed tasks, each with its exact command.
 * Its count says what it counts in the same words as the lists under it ("3 open gates · 1
 * failed task"), and so does the link beside it, so no number stands on its own (decision 194).
 */
import type {
  FailedTaskView,
  GateView,
} from "../../../../src/ui/web/api-types.ts";
import { age, plural } from "../../format.ts";
import { CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { Panel } from "../../kit/card.tsx";
import { Icon } from "../../kit/icons.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { GateCard } from "../shared/gate-card.tsx";
import { RetryCommand } from "../shared/retry-command.tsx";

function FailedRow(props: {
  readonly task: FailedTaskView;
  readonly now: string;
}) {
  const { task } = props;
  const reason = task.failureReason ?? "no reason recorded";
  return (
    <li
      data-slot="failed-task"
      className="border-t-hair border-line px-md py-xs first:border-t-0"
    >
      <div className="flex flex-wrap items-center gap-x-md gap-y-3xs">
        <StatusBadge status="failed" />
        <a href={`#/task/${encodeURIComponent(task.id)}`} className="font-mono">
          {task.id}
        </a>
        <span className="text-muted">{task.factory.name}</span>
        <span className="min-w-0 flex-[1_1_12rem] truncate">{task.title}</span>
        <span
          title={task.failureReason}
          className="min-w-0 flex-[1_1_10rem] truncate text-ink-2"
        >
          {reason}
        </span>
        <span className="whitespace-nowrap text-muted">
          {task.since === undefined ? "" : `${age(task.since, props.now)} ago`}
        </span>
      </div>
      <RetryCommand taskId={task.id} />
    </li>
  );
}

export function NeedsYou(props: {
  readonly gates: readonly GateView[];
  readonly failed: readonly FailedTaskView[];
  readonly now: string;
}) {
  const { gates, failed, now } = props;
  const needs = gates.length + failed.length;
  const counted = [
    plural(gates.length, "open gate"),
    plural(failed.length, "failed task"),
  ].join(" · ");
  return (
    <Panel labelledBy="needs-title" tone={needs > 0 ? "attention" : "plain"}>
      <SectionTitle id="needs-title">
        {needs > 0 ? (
          <span
            aria-hidden="true"
            data-slot="needs-mark"
            className="inline-block size-2.5 rotate-45 bg-accent"
          />
        ) : null}
        Needs you
        <CountBadge count={needs} what={counted} />
        <span data-slot="count-what" className="text-sm font-normal text-muted">
          {counted}
        </span>
        <a
          href="#/inbox"
          className="ml-auto inline-flex items-center gap-3xs text-sm font-normal"
        >
          {gates.length > 0
            ? `Open ${plural(gates.length, "gate")} in the inbox`
            : "Inbox"}
          <Icon name="chevron" size={12} />
        </a>
      </SectionTitle>
      {needs === 0 ? (
        <p className="m-0 text-muted">
          Nothing waits for you: no open gate, no failed task.
        </p>
      ) : null}
      {gates.length > 0 ? (
        <div data-slot="gate-list" className="grid gap-sm">
          {gates.map((gate) => (
            <GateCard key={gate.id} gate={gate} now={now} />
          ))}
        </div>
      ) : null}
      {failed.length > 0 ? (
        <>
          <SectionTitle id="failed-title" level={3}>
            Failed tasks ({failed.length})
          </SectionTitle>
          <ul
            aria-labelledby="failed-title"
            data-slot="failed-list"
            className="m-0 list-none rounded-card border-hair border-line bg-surface p-0"
          >
            {failed.map((task) => (
              <FailedRow key={task.id} task={task} now={now} />
            ))}
          </ul>
        </>
      ) : null}
    </Panel>
  );
}
