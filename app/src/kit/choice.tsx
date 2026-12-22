/** Controls that are on or off, or one of a few: switch, checkbox, radio buttons, option cards. */
import { type ComponentPropsWithRef, useId } from "react";
import "./choice.css";
import { Swap } from "./swap.tsx";

type NativeInput = Omit<
  ComponentPropsWithRef<"input">,
  "className" | "type" | "role" | "id"
>;

interface LabelledInput extends NativeInput {
  readonly label: string;
}

/** Takes effect at once. The word beside it is for the eye; the switch itself says it aloud. */
export function Switch(props: LabelledInput & { readonly checked: boolean }) {
  const { label, ...rest } = props;
  return (
    <label className="kit-choice">
      <input {...rest} type="checkbox" role="switch" className="kit-switch" />
      <span className="kit-choice-label">{label}</span>
      <span className="kit-switch-word" aria-hidden="true">
        <Swap
          shown={rest.checked ? "on" : "off"}
          choices={[
            { id: "on", label: "On" },
            { id: "off", label: "Off" },
          ]}
        />
      </span>
    </label>
  );
}

export function Checkbox(props: LabelledInput) {
  const { label, ...rest } = props;
  return (
    <label className="kit-choice">
      <input {...rest} type="checkbox" className="kit-check" />
      <span className="kit-choice-label">{label}</span>
    </label>
  );
}

interface Option {
  readonly value: string;
  readonly label: string;
  /** What choosing it means. */
  readonly detail?: string;
  readonly disabled?: boolean;
}

interface ChoiceProps {
  /** The question the options answer. */
  readonly legend: string;
  readonly options: readonly Option[];
  /** The chosen option; null while nothing is chosen. */
  readonly value: string | null;
  readonly onChange: (value: string) => void;
}

function Choices(props: ChoiceProps & { readonly card: boolean }) {
  const { legend, options, value, onChange, card } = props;
  const name = useId();
  return (
    <fieldset className="kit-choices" data-card={card}>
      <legend className="kit-choices-legend">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={card ? "kit-ringed kit-card" : "kit-choice"}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={option.disabled ?? false}
            onChange={() => onChange(option.value)}
            className="kit-radio"
          />
          <span className="kit-choice-label">
            {option.label}
            {option.detail !== undefined && (
              <span className="kit-choice-detail"> {option.detail}</span>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export const RadioGroup = (props: ChoiceProps) => (
  <Choices {...props} card={false} />
);

export const OptionCards = (props: ChoiceProps) => <Choices {...props} card />;
