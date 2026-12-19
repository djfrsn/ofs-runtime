/**
 * A labelled choice from a list: the browser's own `select`, so the keyboard works as everywhere
 * (Tab reaches it, the arrow keys change it, it carries a visible focus ring). The current page's
 * controls are selects with these ids, and so are these.
 *
 * Candidate for the kit: the kit has a segmented control, which suits two to four choices, and
 * no select, which a list of factories needs.
 */
import type { ChangeEvent } from "react";

export interface Option {
  readonly value: string;
  readonly label: string;
}

export function SelectField(props: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly Option[];
  readonly onChange: (value: string) => void;
}) {
  const onChange = (event: ChangeEvent<HTMLSelectElement>) =>
    props.onChange(event.currentTarget.value);
  return (
    <label
      htmlFor={props.id}
      data-slot="field"
      className="flex flex-col gap-3xs"
    >
      <span data-slot="field-label" className="text-sm text-muted">
        {props.label}
      </span>
      <select
        id={props.id}
        value={props.value}
        onChange={onChange}
        data-slot="select"
        className="focus-ring max-w-56 min-w-32 cursor-pointer rounded-button frame-button border-line-strong bg-button p-button text-sm text-ink"
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
