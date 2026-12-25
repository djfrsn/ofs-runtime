/**
 * One of several known values, in a form: the browser's own list behind a control that looks like
 * a field. The browser opens it, moves in it and finds a value by its first letters.
 */
import { type KeyboardEvent, type MouseEvent, useId } from "react";
import { describedBy, FieldFrame, type FieldText, markOf } from "./field.tsx";
import { Icon } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./select.css";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  /** Why it cannot be chosen: it stays in the list, off, with this after its label. */
  readonly off?: string | undefined;
}

/** The keys that open the list of what has the focus. */
const OPENS = new Set([" ", "Enter", "ArrowDown", "ArrowUp", "F4"]);

/** Keeps the list of a select that is off closed, and lets it take the focus. */
const CLOSED = {
  onMouseDown: (event: MouseEvent<HTMLSelectElement>) => {
    event.preventDefault();
    event.currentTarget.focus();
  },
  onKeyDown: (event: KeyboardEvent<HTMLSelectElement>) => {
    if (OPENS.has(event.key)) event.preventDefault();
  },
};

export function Select(
  props: FieldText & {
    readonly options: readonly SelectOption[];
    readonly value: string;
    readonly onChange?: (value: string) => void;
    /** Why nothing can be chosen: it looks off, takes the focus and says this in its tooltip. */
    readonly off?: string | undefined;
    /** For the name of a thing in a file, as a stage. */
    readonly mono?: boolean | undefined;
    /** How much of a row of fields it takes; `half` and `stage` stand alone and narrow. */
    readonly width?: "short" | "wide" | "half" | "stage" | undefined;
  },
) {
  const { label, optional, hint, error, options, value, off } = props;
  const id = useId();
  const control = (
    <select
      {...(off === undefined
        ? describedBy(
            `${id}-note`,
            { hint, error },
            optional === true ? markOf(id) : undefined,
          )
        : { ...CLOSED, "aria-disabled": true, "data-disabled": true })}
      id={id}
      className="kit-input kit-select"
      data-mono={props.mono || undefined}
      value={value}
      onChange={(event) => props.onChange?.(event.target.value)}
    >
      {options.map((option) => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.off !== undefined}
        >
          {option.off === undefined
            ? option.label
            : `${option.label} · ${option.off}`}
        </option>
      ))}
    </select>
  );
  return (
    <FieldFrame
      id={id}
      text={{ label, optional, hint, error }}
      width={props.width}
    >
      <span className="kit-select-box">
        {off === undefined ? control : <Tooltip text={off}>{control}</Tooltip>}
        <Icon name="open" size="micro" />
      </span>
    </FieldFrame>
  );
}
