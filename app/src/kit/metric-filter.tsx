/**
 * The row over a page of numbers: what they are narrowed by, and the range they are of. And a few
 * ways to see one thing, side by side. The Tasks page has a bar of its own for a long list; the two
 * are to become one part.
 */
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { Menu, type MenuChoice } from "./menu.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./metric.css";

/** What narrows the numbers, in one line that wraps; what is at its `end` stands at the far side. */
export const FilterRow = (props: {
  readonly children: ReactNode;
  readonly end?: ReactNode;
}) => (
  <div className="ofs-metric-filters">
    <Icon name="filter" />
    {props.children}
    <span className="ofs-metric-filters-end">{props.end}</span>
  </div>
);

/**
 * One of a few values the numbers are narrowed by, behind a pill that names what it is and says the
 * value it has now. With an `icon` it is a button that says its value alone: the range. One that is
 * `notBuilt` is off, and its tooltip says so.
 */
export function FilterPill(props: {
  /** What is chosen: `Worker`. */
  readonly label: string;
  readonly choices: readonly MenuChoice[];
  readonly value: string;
  readonly onChoose: (value: string) => void;
  readonly icon?: IconName;
  readonly notBuilt?: boolean;
}) {
  const { label, choices, value, onChoose, icon, notBuilt = false } = props;
  const chosen = choices.find((choice) => choice.value === value);
  const words = (
    <>
      {icon === undefined ? (
        <>
          <span>{label}</span>
          <span className="ofs-filter-dot" aria-hidden="true">
            ·
          </span>
        </>
      ) : (
        <Icon name={icon} />
      )}
      <span className="ofs-metric-filter-value">{chosen?.label ?? value}</span>
      <Icon name="open" size="small" />
    </>
  );
  const look = icon === undefined ? undefined : "button";
  if (notBuilt)
    return (
      <Tooltip text="Not built yet">
        <button
          type="button"
          className="ofs-metric-filter"
          data-look={look}
          aria-disabled="true"
        >
          {words}
        </button>
      </Tooltip>
    );
  return (
    <Menu
      label={label}
      choices={choices}
      value={value}
      onChoose={onChoose}
      trigger={
        <button type="button" className="ofs-metric-filter" data-look={look}>
          {words}
        </button>
      }
    />
  );
}

/** A few ways to see one thing, side by side; the one chosen is pressed. */
export function Segments(props: {
  /** What is chosen: `Split by`. It is drawn before the choices. */
  readonly label: string;
  readonly items: readonly { readonly value: string; readonly label: string }[];
  readonly value: string;
  readonly onChoose: (value: string) => void;
}) {
  const { label, items, value, onChoose } = props;
  return (
    <fieldset className="ofs-metric-segments">
      <legend className="kit-spoken">{label}</legend>
      <span className="ofs-metric-segments-name" aria-hidden="true">
        {label}
      </span>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={item.value === value}
          onClick={() => onChoose(item.value)}
        >
          {item.label}
        </button>
      ))}
    </fieldset>
  );
}
