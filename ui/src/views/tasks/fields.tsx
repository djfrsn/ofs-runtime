/**
 * Form fields the kit has no component for yet: a labelled select and a labelled search field,
 * each a native control (so the keyboard and a screen reader work as everywhere else), drawn
 * with the tokens only. Candidates for the kit.
 */
import type { ReactNode, Ref } from "react";
import { cx } from "../../kit/cx.ts";

export interface Option {
  readonly value: string;
  readonly label: string;
}

const CONTROL =
  "focus-ring min-h-8 w-full rounded-button frame-button border-line-strong bg-surface px-sm text-sm text-ink";

function Field(props: {
  readonly id: string;
  readonly label: string;
  readonly grow?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <label
      htmlFor={props.id}
      data-slot="field"
      className={cx(
        "flex min-w-0 flex-col gap-3xs",
        props.grow === true ? "flex-[1_1_16rem]" : "flex-[0_1_11rem]",
      )}
    >
      <span data-slot="field-label" className="text-sm text-muted">
        {props.label}
      </span>
      {props.children}
    </label>
  );
}

export function SelectField(props: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly Option[];
  readonly onChange: (value: string) => void;
}) {
  return (
    <Field id={props.id} label={props.label}>
      <select
        id={props.id}
        data-slot="select"
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value)}
        className={cx(CONTROL, "cursor-pointer")}
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function SearchField(props: {
  readonly id: string;
  readonly label: string;
  /** The accessible name, when it says more than the visible label. */
  readonly name: string;
  readonly placeholder: string;
  readonly title: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly inputRef: Ref<HTMLInputElement>;
}) {
  return (
    <Field id={props.id} label={props.label} grow>
      <input
        ref={props.inputRef}
        id={props.id}
        type="search"
        data-slot="search"
        data-filter="tasks"
        aria-label={props.name}
        placeholder={props.placeholder}
        title={props.title}
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value)}
        className={cx(CONTROL, "placeholder:text-faint")}
      />
    </Field>
  );
}
