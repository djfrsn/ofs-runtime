/** One choice from a list that is too long to show. Base UI's select, with the policy's setting. */
import { CSPProvider } from "@base-ui/react/csp-provider";
import { Select as Base } from "@base-ui/react/select";
import { useId, useRef } from "react";
import { describedBy, FieldNote, type FieldText } from "./field.tsx";
import { CheckIcon, ChevronIcon } from "./icons.tsx";
import "./select.css";

interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

interface SelectProps extends FieldText {
  readonly options: readonly SelectOption[];
  /** The chosen option; null while nothing is chosen. */
  readonly value: string | null;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean;
  /** Shows the list from the start. */
  readonly defaultOpen?: boolean;
}

function Options(props: { readonly options: readonly SelectOption[] }) {
  if (props.options.length === 0)
    return <p className="kit-select-empty">There is nothing to choose.</p>;
  return (
    <Base.List>
      {props.options.map(({ value, label, disabled = false }) => (
        <Base.Item
          key={value}
          value={value}
          disabled={disabled}
          className="kit-select-option"
        >
          <Base.ItemText className="kit-select-text">{label}</Base.ItemText>
          <Base.ItemIndicator className="kit-select-check">
            <CheckIcon />
          </Base.ItemIndicator>
        </Base.Item>
      ))}
    </Base.List>
  );
}

export function Select(props: SelectProps) {
  const { label, hint, error, options, value, onChange } = props;
  const { disabled = false, defaultOpen = false } = props;
  const noteId = useId();
  const listPlace = useRef<HTMLDivElement>(null);
  return (
    // Base UI would add a <style> element, which the policy refuses; its rule is in select.css.
    <CSPProvider disableStyleElements>
      <div className="kit-field">
        <Base.Root
          items={options}
          value={value}
          onValueChange={(next) => {
            if (next !== null) onChange(next);
          }}
          disabled={disabled}
          defaultOpen={defaultOpen}
        >
          <Base.Label className="kit-field-label">{label}</Base.Label>
          <Base.Trigger
            className="kit-input kit-select"
            {...describedBy(noteId, { hint, error })}
          >
            <Base.Value className="kit-select-text" placeholder="Choose one" />
            <Base.Icon className="kit-select-icon">
              <ChevronIcon />
            </Base.Icon>
          </Base.Trigger>
          {/* Beside the control: a list may not stand outside the page's landmarks. */}
          <Base.Portal container={listPlace}>
            <Base.Positioner
              className="kit-place"
              positionMethod="fixed"
              align="start"
              alignItemWithTrigger={false}
            >
              <Base.Popup className="kit-popup kit-select-list">
                <Options options={options} />
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </Base.Root>
        <FieldNote id={noteId} hint={hint} error={error} />
        <div ref={listPlace} className="kit-select-place" />
      </div>
    </CSPProvider>
  );
}
