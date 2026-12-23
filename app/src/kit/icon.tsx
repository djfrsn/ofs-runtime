import "./icon.css";

/** Every icon of the kit, each drawn on a grid of 16. */
const PATHS = {
  up: "M8 13V3M4 7l4-4 4 4",
  down: "M8 3v10M4 9l4 4 4-4",
  level: "M3 8h10",
  outside: "M6 4h6v6M12 4l-8 8",
  previous: "M10 4 6 8l4 4",
  next: "M6.33 4l4 4-4 4",
  open: "M4 6l4 4 4-4",
  close: "M4 4l8 8M12 4l-8 8",
  lock: "M5 7h6a1.33 1.33 0 0 1 1.33 1.33v3.34A1.33 1.33 0 0 1 11 13H5a1.33 1.33 0 0 1-1.33-1.33V8.33A1.33 1.33 0 0 1 5 7zM5.67 7V5.33a2.33 2.33 0 0 1 4.66 0V7",
  check: "M3 8.5l3.5 3.5L13 5",
  add: "M8 3.33v9.34M3.33 8h9.34",
  warning: "M8 2.33l6.67 11H1.33zM8 6.67v2.66M8 11.33h.01",
  info: "M2.33 8a5.67 5.67 0 1 0 11.34 0 5.67 5.67 0 1 0-11.34 0M8 7.33v3.34M8 5.33h.01",
  switch: "M5 6l3-3 3 3M5 10l3 3 3-3",
  search: "M3 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M10 10l3.5 3.5",
  sidebar: "M2 3h12v10H2zM6 3v10",
  factory: "M2 13.5V6l4 2.5V6l4 2.5v-6h4v11z",
  dashboard:
    "M2.5 2.5H7v5H2.5zM9 2.5h4.5v3H9zM9 8h4.5v5.5H9zM2.5 10H7v3.5H2.5z",
  inbox: "M2 9l2-6h8l2 6v4H2zM2 9h3.5l1 2h3l1-2H14",
  tasks:
    "M2 4l1.2 1.2L5.5 3M2 8l1.2 1.2L5.5 7M2 12l1.2 1.2L5.5 11M8 4h6M8 8h6M8 12h6",
  blueprint: "M2 2.5h4v4H2zM10 9.5h4v4h-4zM4 6.5v5h6",
  metrics: "M2.5 13.5h11M4.5 11V8M8 11V3M11.5 11V6",
  benchmarks: "M3 14V2.5h9l-2 3 2 3H3",
  improvement: "M2 12l4-4 3 2.5 5-6M10 4.5h4v4",
  settings:
    "M2 5h6M12 5h2M2 11h2M8 11h6M8 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 11a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  plugin: "M6 2v3M10 2v3M4 5h8v3a4 4 0 0 1-8 0zM8 12v2",
  clock:
    "M2.33 8a5.67 5.67 0 1 0 11.34 0 5.67 5.67 0 1 0-11.34 0M8 4.67V8l2.33 1.33",
  back: "M12.67 8H3.33M7.33 4l-4 4 4 4",
  list: "M6 4h7.33M6 8h7.33M6 12h7.33M3 4h.01M3 8h.01M3 12h.01",
  board:
    "M2.67 2.67h4.66v4.66H2.67zM8.67 2.67h4.66v4.66H8.67zM2.67 8.67h4.66v4.66H2.67zM8.67 8.67h4.66v4.66H8.67z",
  tour: "M2.67 2.67H7V7H2.67zM9 9h4.33v4.33H9zM4.8 7v3a1.33 1.33 0 0 0 1.33 1.33H9",
};

export type IconName = keyof typeof PATHS;

/** How many tints a tile has. */
const TINTS = 6;

/** The tint of the thing with this id: the same one each time, whatever stands beside it. */
export function tintOf(id: string): number {
  let sum = 0;
  for (const letter of id)
    sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 997;
  return (sum % TINTS) + 1;
}

/**
 * An icon on a tinted tile, before the name of one thing among several. The tint only helps to
 * tell one thing from the next: it says nothing by itself.
 */
export const Tile = (props: {
  readonly icon: IconName;
  /** One of the six tints, from 1; `tintOf` chooses it from an id. */
  readonly tint: number;
}) => (
  <span className="kit-tile" data-tint={props.tint} aria-hidden="true">
    <Icon name={props.icon} />
  </span>
);

/** Beside words, or in a control that has a name, so it is hidden from a screen reader. */
export function Icon(props: { readonly name: IconName }) {
  return (
    <svg className="kit-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[props.name]} />
    </svg>
  );
}
