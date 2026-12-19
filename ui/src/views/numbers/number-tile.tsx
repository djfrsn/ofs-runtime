/**
 * One number: its label, its value (a link to the tasks it counted), a note, what it is over (its
 * sample), why it could not be computed when it could not, and the one line of its definition
 * the server sent. A value the log did not report says "not reported" and never shows a zero.
 *
 * Candidate for the kit: the kit's StatTile has no note, sample, definition or link label.
 */
import type { ReactNode } from "react";
import type { MeasureView } from "../../../../src/ui/web/api-types.ts";
import { cx } from "../../kit/cx.ts";
import { tasksHref } from "./controls.ts";

export interface NumberSpec {
  /** Names the number for tests and themes (`data-number`), as the current page does. */
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly measure: MeasureView;
  readonly definition: string;
  /** What the number is over: "of 7 tasks that finished". */
  readonly sample: string;
  /** Shown under the value: the mean for each task, or a gap. */
  readonly note?: string | undefined;
  /** Why the number could not be computed; shown only when its value is null. */
  readonly why?: string | undefined;
}

export function NumberTile(props: { readonly spec: NumberSpec }) {
  const { spec } = props;
  const missing = spec.measure.value === null;
  const valueClass = cx(
    "text-stat leading-tight tabular-nums break-words",
    missing ? "font-normal italic text-muted" : "font-semibold text-ink",
  );
  return (
    <li
      data-slot="number"
      data-number={spec.id}
      data-missing={missing ? "true" : undefined}
      className="flex min-w-0 flex-col gap-3xs rounded-card frame-card border-card-line bg-card px-sm py-xs shadow-elevated"
    >
      <span
        data-slot="number-label"
        className="text-sm font-semibold break-words text-muted"
      >
        {spec.label}
      </span>
      {spec.measure.tasks.length > 0 ? (
        <a
          href={tasksHref(spec.measure.tasks)}
          aria-label={`${spec.label}: ${spec.value}. Show the tasks behind it.`}
          data-slot="number-value"
          className={cx(valueClass, "focus-ring w-fit")}
        >
          {spec.value}
        </a>
      ) : (
        <span data-slot="number-value" className={valueClass}>
          {spec.value}
        </span>
      )}
      {missing && spec.why !== undefined ? (
        <span data-slot="number-why" className="text-sm text-ink-2">
          {spec.why}
        </span>
      ) : null}
      {spec.note === undefined ? null : (
        <span data-slot="number-note" className="text-sm text-muted">
          {spec.note}
        </span>
      )}
      <span data-slot="number-sample" className="text-sm text-muted">
        {spec.sample}
      </span>
      <p
        data-slot="number-definition"
        className="m-0 mt-2xs frame-t border-line pt-2xs text-sm break-words text-muted"
      >
        {spec.definition}
      </p>
    </li>
  );
}

/** Numbers side by side, as many to a row as fit. */
export function NumberGrid(props: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <ul
      aria-label={props.label}
      data-slot="number-grid"
      className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-sm p-0"
    >
      {props.children}
    </ul>
  );
}
