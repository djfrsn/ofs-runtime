/** A number of slots with a step down and a step up. One that cannot be taken is dimmed and keeps the focus. */
import type { ReactElement } from "react";
import { numberText } from "./format.ts";
import { Icon, type IconName } from "./icon.tsx";
import "./slots.css";
import { Tooltip } from "./tooltip.tsx";

/** The words of a number of slots: with none, a lane or other work runs where one is spare. */
export const slotWords = (slots: number) =>
  slots === 0
    ? "Spare only"
    : `${numberText(slots)} ${slots === 1 ? "slot" : "slots"}`;

/** The words of a control that is off, over it. */
const Why = (props: {
  readonly off: string | undefined;
  readonly children: ReactElement;
}) =>
  props.off === undefined ? (
    props.children
  ) : (
    <Tooltip text={props.off}>{props.children}</Tooltip>
  );

export function SlotStepper(props: {
  /** What the slots are of, after "Fewer slots" and "More slots": "for Main". */
  readonly of: string;
  readonly value: number;
  /** The number alone, or its words: "4 slots", "Spare only". */
  readonly look?: "number" | "words";
  readonly least: number;
  readonly most?: number;
  /** Why it cannot be worked at all. */
  readonly off?: string | undefined;
  readonly onChange: (slots: number) => void;
}) {
  const { of, value, look = "number", least, most, off, onChange } = props;
  const step = (word: string, icon: IconName, by: -1 | 1, ends: boolean) => {
    const cannot = off !== undefined || ends;
    return (
      <Why off={off}>
        <button
          type="button"
          className="ofs-slots-step"
          aria-label={`${word} slots ${of}`}
          aria-disabled={cannot || undefined}
          onClick={cannot ? undefined : () => onChange(value + by)}
        >
          <Icon name={icon} size="small" />
        </button>
      </Why>
    );
  };
  return (
    <span className="ofs-slots-stepper" data-look={look}>
      {step("Fewer", "less", -1, value <= least)}
      <span className="ofs-slots-number">
        {look === "words" ? slotWords(value) : numberText(value)}
      </span>
      {step("More", "add", 1, most !== undefined && value >= most)}
    </span>
  );
}
