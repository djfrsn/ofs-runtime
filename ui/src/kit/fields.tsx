/**
 * Form fields: a labelled select and a labelled search field. Each is the browser's own control
 * inside a real `label`, so the keyboard and a screen reader work as everywhere else; each part
 * carries its slot (`field`, `field-label`, `select`, `search`). The fields filter what this page
 * shows; none sends anything to the server.
 */
import type { ReactNode, Ref } from "react";
import type { DataAttributes } from "./attributes.ts";
import { cx } from "./cx.ts";

export interface FieldOption {
  readonly value: string;
  readonly label: string;
}

/**
 * How the field takes the space of a row of fields: `auto` as wide as its control, `narrow` a
 * filter beside others (11rem, may shrink), `wide` the one that grows (a search).
 */
export type FieldBasis = "auto" | "narrow" | "wide";

const BASIS = {
  auto: "flex-[0_1_auto]",
  narrow: "flex-[0_1_11rem]",
  wide: "flex-[1_1_16rem]",
} satisfies { readonly [B in FieldBasis]: string };

const CONTROL =
  "focus-ring min-h-8 max-w-full rounded-field frame-button border-line-strong bg-field px-sm text-sm text-ink";

function Field(props: {
  readonly id: string;
  readonly label: string;
  readonly basis: FieldBasis;
  readonly children: ReactNode;
}) {
  return (
    <label
      htmlFor={props.id}
      data-slot="field"
      className={cx("flex min-w-0 flex-col gap-3xs", BASIS[props.basis])}
    >
      <span data-slot="field-label" className="text-sm text-muted">
        {props.label}
      </span>
      {props.children}
    </label>
  );
}

export function SelectField(
  props: DataAttributes & {
    readonly id: string;
    readonly label: string;
    readonly value: string;
    readonly options: readonly FieldOption[];
    readonly onChange: (value: string) => void;
    readonly basis?: FieldBasis;
    readonly title?: string;
    /** The select's slot name (`select` by default). */
    readonly slot?: string;
  },
) {
  const { id, label, value, options, onChange, basis, title, slot, ...data } =
    props;
  return (
    <Field id={id} label={label} basis={basis ?? "auto"}>
      <select
        {...data}
        id={id}
        data-slot={slot ?? "select"}
        title={title}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className={cx(CONTROL, "min-w-32 cursor-pointer")}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function SearchField(
  props: DataAttributes & {
    readonly id: string;
    readonly label: string;
    readonly value: string;
    readonly onChange: (value: string) => void;
    /** The accessible name, when it says more than the visible label. */
    readonly name?: string;
    readonly placeholder?: string;
    readonly title?: string;
    readonly basis?: FieldBasis;
    /** For a view that moves the focus to the field (a key that starts a search). */
    readonly inputRef?: Ref<HTMLInputElement>;
  },
) {
  const {
    id,
    label,
    value,
    onChange,
    name,
    placeholder,
    title,
    basis,
    inputRef,
    ...data
  } = props;
  return (
    <Field id={id} label={label} basis={basis ?? "wide"}>
      <input
        {...data}
        ref={inputRef}
        id={id}
        type="search"
        data-slot="search"
        aria-label={name}
        placeholder={placeholder}
        title={title}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className={cx(CONTROL, "w-full placeholder:text-faint")}
      />
    </Field>
  );
}
