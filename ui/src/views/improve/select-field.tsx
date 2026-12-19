/**
 * A labelled choice of one among many (a factory): the browser's own `select`, so the keyboard
 * and a screen reader work as everywhere. The kit has no such field yet; this one is written to
 * its rules (tokens only, a `data-slot` on every part) so it can move there.
 */
export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export function SelectField(props: {
  readonly id: string;
  readonly label: string;
  readonly options: readonly SelectOption[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label
      htmlFor={props.id}
      data-slot="field"
      className="inline-flex flex-col gap-3xs"
    >
      <span data-slot="field-label" className="text-sm text-muted">
        {props.label}
      </span>
      <select
        id={props.id}
        data-slot="field-select"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        className="focus-ring min-w-40 max-w-full cursor-pointer rounded-button frame-button border-line-strong bg-button p-button text-base text-ink"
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
