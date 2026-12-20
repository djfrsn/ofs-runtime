/**
 * Small parts of the task list the kit has no component for: the cost of a task with what is
 * missing from it, the rework count that says what it counts, and a task's status with its
 * meaning under it (the kit's `StatusBadge meaning` puts it beside, in other words).
 */
import type {
  CostView,
  TaskRowView,
} from "../../../../src/ui/server/api-types.ts";
import { costText, statusMeaning } from "../../format.ts";
import { StatusBadge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { Icon } from "../../kit/icons.tsx";

/** A cost: "not reported" (never "$0.00") when no turn reported one, and the gap in words. */
export function CostCell(props: { readonly cost: CostView }) {
  const text = costText(props.cost);
  return (
    <span
      data-slot="cost"
      title={text.note ?? undefined}
      className="inline-flex flex-col items-end"
    >
      <span
        data-slot="cost-value"
        data-missing={text.missing ? "true" : undefined}
        className={cx(text.missing && "text-muted italic")}
      >
        {text.main}
      </span>
      {text.note !== null && !text.missing ? (
        <span data-slot="cost-note" className="text-xs text-muted">
          {text.note}
        </span>
      ) : null}
    </span>
  );
}

/** The rework count; a zero stays a plain "0", and the definition is in the tooltip. */
export function ReworkCell(props: {
  readonly rework: number;
  readonly definition: string;
}) {
  return (
    <span
      data-slot="rework"
      title={props.definition}
      className={cx(
        "inline-flex items-center gap-3xs",
        props.rework > 0 && "font-semibold text-ink",
      )}
    >
      {props.rework > 0 ? <Icon name="kickback" size={12} /> : null}
      {String(props.rework)}
    </span>
  );
}

/** Whether a task is shown as running while no runtime process is alive to run it. */
export function staleRunning(
  task: TaskRowView,
  runtimeAlive: boolean,
): boolean {
  return task.status === "running" && !runtimeAlive;
}

/** A status with what it means under it; the meaning wraps over as many lines as it needs. */
export function StatusWithMeaning(props: {
  readonly task: TaskRowView;
  readonly runtimeAlive: boolean;
}) {
  return (
    <>
      <StatusBadge
        status={props.task.status}
        stale={staleRunning(props.task, props.runtimeAlive)}
        retryDueAt={props.task.retryDueAt}
        wrap
      />
      <span
        data-slot="status-meaning"
        className="mt-3xs block text-sm leading-tight break-words text-muted"
      >
        {/* A command of the task waits for a slot of a queue of heavy commands: say that
            instead, because no command of the task is running (docs/execution.md). */}
        {props.task.waitingForSlot?.message ?? statusMeaning(props.task.status)}
      </span>
    </>
  );
}
