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
  filter: "M2 3.33h12L9.33 8.67v4L6.67 14V8.67z",
  clock:
    "M2.33 8a5.67 5.67 0 1 0 11.34 0 5.67 5.67 0 1 0-11.34 0M8 4.67V8l2.33 1.33",
  hand: "M5.33 7.33V3.67a1 1 0 0 1 2 0V7.33m0 -0.67V3a1 1 0 0 1 2 0V7.33m0 -0.33a1 1 0 0 1 2 0v3.33a4 4 0 0 1 -4 4h-0.67a4 4 0 0 1 -3.33 -1.87L3.33 11c-0.53 -0.87 0.67 -1.87 1.47 -1.2L5.33 10.33V7.33",
  back: "M12.67 8H3.33M7.33 4l-4 4 4 4",
  list: "M6 4h7.33M6 8h7.33M6 12h7.33M3 4h.01M3 8h.01M3 12h.01",
  pattern: "M2.5 4h4M9.5 4h4M2.5 8h4M9.5 8h4M2.5 12h4",
  play: "M5 3.5v9l7-4.5z",
  pause: "M5.67 3.67v8.66M10.33 3.67v8.66",
  box: "M2.67 5.67h10.66V13H2.67zM2 3h12v2.67H2zM6.67 8.33h2.66",
  sun: `${ring(8, 8, 2.67)}M8 1.67v1.66M8 12.67v1.66M1.67 8h1.66M12.67 8h1.66M3.53 3.53l1.14 1.14M11.33 11.33l1.14 1.14M12.47 3.53l-1.14 1.14M4.67 11.33l-1.14 1.14`,
  funnel: "M2.67 3.33h10.66l-4 5v4.34l-2.66 1V8.33z",
  pencil: "M2.67 13.33l.66-2.66 7.34-7.34 2 2-7.34 7.34zM9.33 4.67l2 2",
  file: "M4 1.67h5l3 3v9.66H4zM9 1.67v3h3",
  // The Blueprint: what a node is, and the controls of its canvas.
  start: "M8 2l5 2.75v6.5L8 14l-5-2.75v-6.5zM8 6v4M6 8h4",
  end: "M2.3 8a5.7 5.7 0 1 0 11.4 0 5.7 5.7 0 1 0-11.4 0M5.5 8.2l1.8 1.8 3.4-3.6",
  stage: "M8 2l5 2.75v6.5L8 14l-5-2.75v-6.5zM3 4.75l5 2.75 5-2.75M8 7.5V14",
  triage:
    "M5.5 8a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  spec: "M8 8c0-3 1-5.5 3-5.5s2 3.5-3 5.5M8 8c3 0 5.5 1 5.5 3s-3.5 2-5.5-3M8 8c0 3-1 5.5-3 5.5S3 10 8 8M8 8c-3 0-5.5-1-5.5-3S6 3 8 8",
  implement:
    "M7.47 8a.53.53 0 1 0 1.06 0 .53.53 0 1 0-1.06 0M2 8a6 2.4 0 1 0 12 0 6 2.4 0 1 0-12 0M5 2.81a6 2.4 60 1 0 6 10.39 6 2.4 60 1 0-6-10.39",
  security:
    "M8 2l5 1.8v3.7c0 3-2 5.2-5 6.5-3-1.3-5-3.5-5-6.5V3.8zM6 8l1.5 1.5 2.7-2.9",
  review:
    "M1.5 8c1.6-2.8 3.8-4.2 6.5-4.2S12.9 5.2 14.5 8c-1.6 2.8-3.8 4.2-6.5 4.2S3.1 10.8 1.5 8M6 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  gate: "M5.5 8.5v-5a1 1 0 0 1 2 0V7M7.5 4V2.8a1 1 0 0 1 2 0V7M9.5 4a1 1 0 0 1 2 0v5.5c0 2.5-1.5 4-3.75 4-1.8 0-2.9-.8-3.9-2.5L2.7 9.3a1 1 0 0 1 1.7-1l1.1 1.4",
  transition: "M14 2L2 7l4.5 2zM14 2L9 14 6.5 9",
  worker:
    "M3.5 6h9v6.5h-9zM8 6V3.5M8 3.3h.01M6 9h.01M10 9h.01M1.5 8.5v2M14.5 8.5v2",
  // The routes of a stage: on, ahead past others, and back; and what is spread, drawn together.
  on: "M3.33 8h9.34M8.67 4l4 4-4 4",
  ahead: "M4 4.67 7.33 8 4 11.33M8.67 4.67 12 8l-3.33 3.33",
  return: "M6 9.33 2.67 6 6 2.67M2.67 6h7a3.67 3.67 0 0 1 0 7.33H7.33",
  gather: "M4.67 2.67 8 6l3.33-3.33M4.67 13.33 8 10l3.33 3.33",
  map: "M2 4l4-1.5 4 1.5 4-1.5V12l-4 1.5L6 12l-4 1.5zM6 2.5V12M10 4v9.5",
  code: "M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5",
  pointer: "M3.5 2.5l9 4-3.8 1.4-1.4 3.8z",
  less: "M3.33 8h9.34",
  flag: "M3.33 14V2.67M3.33 2.67c2.67-1.33 4.67 1.33 8 0V8c-3.33 1.33-5.33-1.33-8 0",
  fit: "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10",
  help: "M2.33 8a5.67 5.67 0 1 0 11.34 0 5.67 5.67 0 1 0-11.34 0M6.3 6.3a1.8 1.8 0 1 1 2.6 1.6c-.6.3-.9.7-.9 1.3M8 11.3h.01",
  input: "M2 8h8M7 5l3 3-3 3M13 3v10",
  output: "M14 8H6M9 5L6 8l3 3M3 3v10",
  panel: "M2 3h12v10H2zM10 3v10",
  // A sheet with its corner folded, and a folder with its tab: what the request box of New task
  // names a file and a repository with.
  document: "M4 2h5.33L12 4.67V14H4zM9.33 2v2.67H12",
  folder: "M2.33 4.33h4L7.67 6h6v6.67H2.33z",
  // What moves a row of an ordered list, and the window over a page.
  grip: [4, 8, 12]
    .flatMap((y) => [ring(5.67, y, 0.4), ring(10.33, y, 0.4)])
    .join(""),
  dots: [3.67, 8, 12.33].map((x) => ring(x, 8, 0.4)).join(""),
  top: "M3.33 3h9.34M8 13.33V6M4.67 9 8 5.67 11.33 9",
  bottom: "M3.33 13h9.34M8 2.67v7.66M4.67 7 8 10.33 11.33 7",
  higher: "M4 9.67l4-4 4 4",
  fill: "M9.67 3H13v3.33M6.33 13H3V9.67M12.67 3.33l-4 4M3.33 12.67l4-4",
  copy: "M5.67 5.67H13V13H5.67zM10.33 5.67V3H3v7.33h2.67",
  bin: "M3 4.67h10M6.33 4.67V3h3.34v1.67M4.33 4.67 5 13h6l.67-8.33",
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
