/**
 * Small parts of the task list that the kit has no component for yet: the cost of a task with
 * what is missing from it, the rework count that says what it counts, the kickback symbol, and
 * a task's status with its meaning under it. Candidates for the kit.
 */
import type {
  CostView,
  TaskRowView,
} from "../../../../src/ui/web/api-types.ts";
import { costText, statusMeaning } from "../../format.ts";
import { StatusBadge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";

/** The kickback symbol: an arrow that turns back. Decoration beside a number that says it. */
function KickbackIcon(props: { readonly size?: number }) {
  const size = props.size ?? 12;
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-slot="icon"
      data-icon="kickback"
      className="inline-block flex-none align-middle"
    >
      <path
        d="M6 3.5 2.5 7 6 10.5M2.8 7h7.2a3.5 3.5 0 0 1 0 7H8"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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
      {props.rework > 0 ? <KickbackIcon /> : null}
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
      />
      <span
        data-slot="status-meaning"
        className="mt-3xs block text-sm leading-tight break-words text-muted"
      >
        {statusMeaning(props.task.status)}
      </span>
    </>
  );
}
