/**
 * A few ways to look at what is under them, side by side, one of them pressed: `segments` on a
 * quiet fill at the end of a card's head, `chips` over a list, each with how many are in it. One
 * the control room cannot show yet is off, and its tooltip says so.
 */
import "./choices.css";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

export interface Choice {
  readonly value: string;
  readonly label: string;
  /** The label by its identifiers, as its title. */
  readonly known?: string | undefined;
  /** How many are in it, after its label. */
  readonly count?: number | undefined;
  readonly notBuilt?: boolean;
}

export function Choices(props: {
  /** What is chosen: the accessible name of the group. */
  readonly label: string;
  readonly look: "segments" | "chips";
  /** With `segments`: `tall` at the end of a setting's row. */
  readonly size?: "tall";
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
      data-size={props.size}
    >
      {items.map((item) => {
        const { value: id, label: text, known, count, notBuilt = false } = item;
        const button = (
          <button
            key={id}
            type="button"
            className="ofs-choice"
            title={known}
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
  /** Without a name it is what a time is chosen with: only what it is set to. */
  readonly name?: string;
  readonly value: string;
  /** What it would do, read to who does not see where it stands. */
  readonly about: string;
  readonly icon?: IconName;
}) => (
  <Tooltip text="Not built yet">
    <button
      type="button"
      className="ofs-off-filter"
      data-look={props.name === undefined ? "range" : undefined}
      aria-disabled
    >
      {props.icon !== undefined && <Icon name={props.icon} size="small" />}
      {props.name !== undefined && (
        <>
          <span>{props.name}</span>
          <span aria-hidden="true">·</span>
        </>
      )}
      <strong>{props.value}</strong>
      <Icon name="open" size="small" />
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);

/** The sign that what follows it filters the page. */
export const FilterSign = () => (
  <span className="ofs-filter-sign">
    <Icon name="funnel" />
  </span>
);
