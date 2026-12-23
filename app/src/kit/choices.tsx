/**
 * A few ways to look at what is under them, side by side, one of them pressed: `segments` on a
 * quiet fill at the end of a card's head, `chips` over a list, each with how many are in it. One
 * the control room cannot show yet is off, and its tooltip says so.
 */
import "./choices.css";
import { Icon } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

export interface Choice {
  readonly value: string;
  readonly label: string;
  /** How many are in it, after its label. */
  readonly count?: number | undefined;
  readonly notBuilt?: boolean;
}

export function Choices(props: {
  /** What is chosen: the accessible name of the group. */
  readonly label: string;
  readonly look: "segments" | "chips";
  readonly items: readonly Choice[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const { label, look, items, value, onChange } = props;
  return (
    <div
      role="group"
      aria-label={label}
      className="ofs-choices"
      data-look={look}
    >
      {items.map(({ value: id, label: text, count, notBuilt = false }) => {
        const button = (
          <button
            key={id}
            type="button"
            className="ofs-choice"
            aria-pressed={id === value}
            aria-disabled={notBuilt || undefined}
            onClick={() => {
              if (!notBuilt) onChange(id);
            }}
          >
            {text}
            {count !== undefined && (
              <span className="ofs-choice-count">
                {count.toLocaleString("en-US")}
              </span>
            )}
          </button>
        );
        return notBuilt ? (
          <Tooltip key={id} text="Not built yet">
            {button}
          </Tooltip>
        ) : (
          button
        );
      })}
    </div>
  );
}

/**
 * A filter the design has and the control room cannot work yet: its name, what it would be set to,
 * drawn where it stands there, off. `icon` stands before it, for the first of a row.
 */
export const OffFilter = (props: {
  readonly name: string;
  readonly value: string;
  /** What it would do, read to who does not see where it stands. */
  readonly about: string;
}) => (
  <Tooltip text="Not built yet">
    <button type="button" className="ofs-off-filter" aria-disabled>
      <span>{props.name}</span>
      <span aria-hidden="true">·</span>
      <strong>{props.value}</strong>
      <Icon name="open" size="small" />
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);
