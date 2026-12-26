/**
 * One of several things to be at, behind the button that says which it is now. Choosing one is done
 * at once and closes it.
 */
import { Menu as Base } from "@base-ui/react/menu";
import { type ReactElement, type ReactNode, useRef } from "react";
import { Icon } from "./icon.tsx";
import "./menu.css";

export interface MenuChoice {
  readonly value: string;
  readonly label: string;
  /** What tells it from another of the same name. */
  readonly detail?: string | undefined;
  /** A mark after its words: a count, a badge. */
  readonly end?: ReactNode;
}

function Choice({ value, label, detail, end }: MenuChoice) {
  return (
    <Base.RadioItem
      value={value}
      label={label}
      closeOnClick
      className="kit-menu-choice"
    >
      <span className="kit-menu-words" title={label}>
        <span className="kit-menu-line">{label}</span>
        {detail !== undefined && (
          <span className="kit-menu-line kit-menu-detail">{detail}</span>
        )}
      </span>
      {end}
      <span className="kit-menu-check">
        <Base.RadioItemIndicator>
          <Icon name="check" />
        </Base.RadioItemIndicator>
      </span>
    </Base.RadioItem>
  );
}

export function Menu(props: {
  /** The button that opens it; the focus returns there. */
  readonly trigger: ReactElement;
  /** What is chosen here, for someone who does not see the button. */
  readonly label: string;
  readonly choices: readonly MenuChoice[];
  /** The one it is now; undefined when it is none of them. */
  readonly value: string | undefined;
  readonly onChoose: (value: string) => void;
}) {
  const { trigger, label, choices, value, onChoose } = props;
  const place = useRef<HTMLDivElement>(null);
  return (
    // The next key goes to the row that is lit, before the menu's next frame gives it the focus.
    <Base.Root
      modal={false}
      onItemHighlighted={(item, { reason }) => {
        if (reason !== "pointer") item?.focus({ preventScroll: true });
      }}
    >
      <Base.Trigger render={trigger} />
      {/* Beside its button: it may not stand outside the page's landmarks. */}
      <div ref={place} className="kit-menu-place" />
      <Base.Portal container={place}>
        <Base.Positioner
          className="kit-place"
          positionMethod="fixed"
          align="start"
        >
          <Base.Popup className="kit-popup kit-menu">
            <Base.RadioGroup
              aria-label={label}
              value={value ?? null}
              onValueChange={(next: unknown) => onChoose(String(next))}
            >
              {choices.map((choice) => (
                <Choice key={choice.value} {...choice} />
              ))}
            </Base.RadioGroup>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
