import "./icon.css";

/** A box with round corners, as a path. */
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;

/** A circle, as a path. */
const ring = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/**
 * Every icon of the kit, each drawn on a grid of 16. Those of the sidebar are the design's, which
 * are drawn on a grid of 24: two thirds of each of its numbers.
 */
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
  search: `${ring(7.33, 7.33, 4.33)}M13.33 13.33l-2.53-2.53`,
  sidebar: `${box(2.33, 3, 11.33, 10, 1.67)}M6.33 3v10`,
  chevron: "M6.33 4l4 4-4 4",
  branch: `${ring(4.33, 3.67, 1.47)}${ring(4.33, 12.33, 1.47)}${ring(11.67, 5, 1.47)}M4.33 5.13v5.73M11.67 6.47c0 2.67-3 2.87-4.33 4`,
  factory: "M2 13.5V6l4 2.5V6l4 2.5v-6h4v11z",
  dashboard: [
    box(2.67, 2.67, 4.67, 4.67, 0.67),
    box(8.67, 2.67, 4.67, 4.67, 0.67),
    box(2.67, 8.67, 4.67, 4.67, 0.67),
    box(8.67, 8.67, 4.67, 4.67, 0.67),
  ].join(""),
  inbox: "M2 9l2-6h8l2 6v4H2zM2 9h3.5l1 2h3l1-2H14",
  "new-task":
    "M14 7.67a5.6 5.6 0 0 1-5.67 5.53c-.8 0-1.53-.13-2.2-.47L2.67 13.33l.73-2.27A5.33 5.33 0 1 1 14 7.67zM8.33 5.67v4M6.33 7.67h4",
  tasks: "M4.67 3.67 12.33 8l-7.66 4.33z",
  blueprint: `${box(2.67, 2.67, 4.33, 4.33, 1)}${box(9, 9, 4.33, 4.33, 1)}M4.8 7v3a1.33 1.33 0 0 0 1.33 1.33H9`,
  workers: `${box(3, 5, 10, 7.33, 2)}M6.33 8.33h.01M9.67 8.33h.01M8 2.67V5M5.33 12.33v1.34M10.67 12.33v1.34`,
  automations: "M8.67 1.67 3 9h4.33l-.66 5.33L12.33 7H8z",
  scorers: "M8 14V9.33M5.67 2h4.66l-.66 4.33 1.66 2v1H4.67v-1l1.66-2z",
  metrics: "M2.67 13.33V8M6.67 13.33v-10M10.67 13.33V10M1.67 13.33h12.66",
  benchmarks:
    "M5.33 13.67h5.34M8 11v2.67M4.33 2.33h7.34v3a3.67 3.67 0 0 1-7.34 0zM4.33 3.67H2.67v.66a2.33 2.33 0 0 0 2 2.27M11.67 3.67H14v.66a2.33 2.33 0 0 1-2 2.27",
  improvement: "M2 11l4-4.33 2.67 2.66L14 4M10.33 4H14v3.67",
  view: "M3.33 8.33l3 3L12.67 5",
  definition: "M5.33 4.67 2 8l3.33 3.33M10.67 4.67 14 8l-3.33 3.33",
  settings: `${ring(8, 8, 2.13)}M8 1.87V3.6M8 12.4v1.73M1.87 8H3.6M12.4 8h1.73M3.67 3.67l1.26 1.26M11.07 11.07l1.26 1.26M12.33 3.67l-1.26 1.26M4.93 11.07l-1.26 1.26`,
  plugin:
    "M6 1.67v3M10 1.67v3M4.33 4.67h7.34v2.66a3.67 3.67 0 0 1-7.34 0zM8 11v3.33",
  clock:
    "M2.33 8a5.67 5.67 0 1 0 11.34 0 5.67 5.67 0 1 0-11.34 0M8 4.67V8l2.33 1.33",
  back: "M12.67 8H3.33M7.33 4l-4 4 4 4",
  list: "M6 4h7.33M6 8h7.33M6 12h7.33M3 4h.01M3 8h.01M3 12h.01",
  pattern: "M2.5 4h4M9.5 4h4M2.5 8h4M9.5 8h4M2.5 12h4",
  play: "M5 3.5v9l7-4.5z",
  funnel: "M2.67 3.33h10.66l-4 5v4.34l-2.66 1V8.33z",
  pencil: "M2.67 13.33l.66-2.66 7.34-7.34 2 2-7.34 7.34zM9.33 4.67l2 2",
  file: "M4 1.67h5l3 3v9.66H4zM9 1.67v3h3",
  // A sheet with its corner folded, and a folder with its tab: what the request box of New task
  // names a file and a repository with.
  document: "M4 2h5.33L12 4.67V14H4zM9.33 2v2.67H12",
  folder: "M2.33 4.33h4L7.67 6h6v6.67H2.33z",
};

export type IconName = keyof typeof PATHS;

/** How many tints a tile has. */
const TINTS = 6;

/** The tint of the thing with this id: the same one each time, whatever stands beside it. */
export function tintOf(id: string): number {
  // As the sidebar numbers a factory's id for its icon (`shell/factory-tile.tsx`), so that a
  // factory has one hue in both places.
  let sum = 2_166_136_261;
  for (const letter of id)
    sum = Math.imul(sum ^ letter.charCodeAt(0), 16_777_619);
  sum = Math.imul(sum ^ (sum >>> 15), 2_246_822_519);
  return 1 + (((sum ^ (sum >>> 13)) >>> 0) % TINTS);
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
export function Icon(props: {
  readonly name: IconName;
  /** Smaller than a row's icon: beside a line of small words, or as a mark at a row's end. */
  readonly size?: "small" | "micro";
  /** With the thin line of the sidebar's icons. */
  readonly fine?: boolean;
}) {
  const { name, size, fine = false } = props;
  return (
    <svg
      className="kit-icon"
      viewBox="0 0 16 16"
      aria-hidden="true"
      data-size={size}
      data-fine={fine}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
