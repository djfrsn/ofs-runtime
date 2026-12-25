/**
 * The bar over a long list: its search, what narrows it, how it is ordered, and the ways to look at
 * it. And the buttons that stand beside the title of the page it is on.
 */
import type { ReactNode } from "react";
import { Switch } from "./choice.tsx";
import { Icon, type IconName } from "./icon.tsx";
import "./list-bar.css";
import { Menu, type MenuChoice } from "./menu.tsx";
import { Tooltip } from "./tooltip.tsx";

/**
 * Its parts in one line, which wraps when they do not fit. What is at its `end` stands at the far
 * side, and between the two is room for a `note`, which moves nothing when it comes or goes.
 */
export function ListBar(props: {
  readonly children: ReactNode;
  /** Said in passing about the list, and read out when it changes. */
  readonly note?: string;
  readonly end?: ReactNode;
}) {
  return (
    <div className="ofs-list-bar">
      {props.children}
      <span className="ofs-list-bar-note" role="status">
        {props.note}
      </span>
      {props.end}
    </div>
  );
}

/** A text the list is searched for, as it is typed. Its label is its name and its placeholder. */
export function SearchField(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const { label, value, onChange } = props;
  return (
    <label className="kit-ringed ofs-search">
      <Icon name="search" />
      <input
        type="search"
        className="ofs-search-input"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </label>
  );
}

/**
 * One of a few values the list is narrowed or ordered by, behind a button that names what it is and
 * says the value it has now. One that is `notBuilt` is off, and its tooltip says so.
 */
export function FilterMenu(props: {
  /** What is chosen: "Stage". */
  readonly label: string;
  readonly choices: readonly MenuChoice[];
  readonly value: string;
  readonly onChoose: (value: string) => void;
  readonly notBuilt?: boolean;
}) {
  const { label, choices, value, onChoose, notBuilt = false } = props;
  const chosen = choices.find((choice) => choice.value === value);
  const words = (
    <>
      <span className="ofs-filter-name">{label}</span>
      <span className="ofs-filter-value">{chosen?.label ?? value}</span>
      <Icon name="open" />
    </>
  );
  if (notBuilt)
    return (
      <Tooltip text="Not built yet">
        <button type="button" className="ofs-filter-button" aria-disabled>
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
        <button type="button" className="ofs-filter-button">
          {words}
        </button>
      }
    />
  );
}

/** What the list also shows while it is on, in a control as high as those beside it. */
export const FilterSwitch = (props: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) => (
  <span className="ofs-filter-switch">
    <Switch
      label={props.label}
      checked={props.checked}
      onChange={(event) => props.onChange(event.currentTarget.checked)}
    />
  </span>
);

interface Segment {
  readonly value: string;
  readonly label: string;
  readonly icon?: IconName;
  /** How many the list has that way, after its name. */
  readonly count?: number;
  /** The control room cannot show the list this way yet. */
  readonly notBuilt?: boolean;
}

/** The ways to look at one list, or its parts, side by side; the one it is shown in is pressed. */
export function Segments(props: {
  /** What is chosen: "View". */
  readonly label: string;
  readonly items: readonly Segment[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const { label, items, value, onChange } = props;
  return (
    <div role="group" aria-label={label} className="ofs-segments">
      {items.map((item) => {
        const { value: id, label: text, icon, count, notBuilt = false } = item;
        const button = (
          <button
            key={id}
            type="button"
            className="ofs-segment"
            aria-pressed={id === value}
            aria-disabled={notBuilt || undefined}
            onClick={() => {
              if (!notBuilt) onChange(id);
            }}
          >
            {icon !== undefined && <Icon name={icon} />}
            {text}
            {count !== undefined && (
              <span className="ofs-segment-count">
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

/** What a button of such a page shows in place of doing it: the words and the command to copy. */
export const HowTo = (props: { readonly children: ReactNode }) => (
  <div className="ofs-how-to">{props.children}</div>
);

/** The buttons beside the title of a page with a list, the main one last. */
export const PageActions = (props: { readonly children: ReactNode }) => (
  <div className="ofs-page-actions">{props.children}</div>
);

/**
 * A page that is one long list: the tabs by state under the page's title, the bar under them where
 * there is one, and the list. The distances between them are the page's, not those of a stack.
 */
export const ListPage = (props: {
  /** The head of a page that draws its own: the tabs and the list then stand a card's room under it. */
  readonly head?: ReactNode;
  readonly tabs: ReactNode;
  readonly bar?: ReactNode;
  /** The parts of the tab that is shown, and what sets them apart. */
  readonly parts?: { readonly choice: ReactNode; readonly note: string };
  readonly children: ReactNode;
}) => (
  <div className="ofs-list-page" data-head={props.head !== undefined}>
    {props.head}
    {props.tabs}
    {props.bar !== undefined && (
      <div className="ofs-list-page-bar">{props.bar}</div>
    )}
    {props.parts !== undefined && (
      <div className="ofs-list-page-parts">
        {props.parts.choice}
        <span>{props.parts.note}</span>
      </div>
    )}
    <div className="ofs-list-page-rows">{props.children}</div>
  </div>
);
