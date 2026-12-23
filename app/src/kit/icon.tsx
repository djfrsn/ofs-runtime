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
  // The Blueprint: what a node is, and the controls of its canvas.
  start: "M3 3h10v10H3zM8 5.5v5M5.5 8h5",
  end: "M2.3 8a5.7 5.7 0 1 0 11.4 0 5.7 5.7 0 1 0-11.4 0M5.5 8.2l1.8 1.8 3.4-3.6",
  stage: "M8 2l5 2.75v6.5L8 14l-5-2.75v-6.5zM3 4.75l5 2.75 5-2.75M8 7.5V14",
  triage:
    "M5.5 8a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  spec: "M8 8c0-3 1-5.5 3-5.5s2 3.5-3 5.5M8 8c3 0 5.5 1 5.5 3s-3.5 2-5.5-3M8 8c0 3-1 5.5-3 5.5S3 10 8 8M8 8c-3 0-5.5-1-5.5-3S6 3 8 8",
  implement:
    "M2 8a6 2.5 0 1 0 12 0 6 2.5 0 1 0-12 0M8 2a2.5 6 0 1 0 0 12A2.5 6 0 1 0 8 2",
  security:
    "M8 2l5 1.8v3.7c0 3-2 5.2-5 6.5-3-1.3-5-3.5-5-6.5V3.8zM6 8l1.5 1.5 2.7-2.9",
  review:
    "M1.5 8c1.6-2.8 3.8-4.2 6.5-4.2S12.9 5.2 14.5 8c-1.6 2.8-3.8 4.2-6.5 4.2S3.1 10.8 1.5 8M6 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  gate: "M5.5 8.5v-5a1 1 0 0 1 2 0V7M7.5 4V2.8a1 1 0 0 1 2 0V7M9.5 4a1 1 0 0 1 2 0v5.5c0 2.5-1.5 4-3.75 4-1.8 0-2.9-.8-3.9-2.5L2.7 9.3a1 1 0 0 1 1.7-1l1.1 1.4",
  transition: "M14 2L2 7l4.5 2zM14 2L9 14 6.5 9",
  worker:
    "M3.5 6h9v6.5h-9zM8 6V3.5M8 3.3h.01M6 9h.01M10 9h.01M1.5 8.5v2M14.5 8.5v2",
  map: "M2 4l4-1.5 4 1.5 4-1.5V12l-4 1.5L6 12l-4 1.5zM6 2.5V12M10 4v9.5",
  code: "M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5",
  pointer: "M3.5 2.5l9 4-3.8 1.4-1.4 3.8z",
  less: "M3.33 8h9.34",
  fit: "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10",
  help: "M2.33 8a5.67 5.67 0 1 0 11.34 0 5.67 5.67 0 1 0-11.34 0M6.3 6.3a1.8 1.8 0 1 1 2.6 1.6c-.6.3-.9.7-.9 1.3M8 11.3h.01",
  input: "M2 8h8M7 5l3 3-3 3M13 3v10",
  output: "M14 8H6M9 5L6 8l3 3M3 3v10",
  panel: "M2 3h12v10H2zM10 3v10",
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

/** An icon at a place in a drawing: inside an `svg`, where a size in CSS would not place it. */
export const IconAt = (props: {
  readonly name: IconName;
  readonly x: number;
  readonly y: number;
}) => (
  <svg
    className="kit-icon"
    x={props.x}
    y={props.y}
    width="16"
    height="16"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path d={PATHS[props.name]} />
  </svg>
);
