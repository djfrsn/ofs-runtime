import "./icon.css";

/** The icons of a record's page, each drawn on a grid of 24, as the design draws its own. */
const DRAWN = {
  back: "M19 12H5M11 6l-6 6 6 6",
  edit: "M4 20h4L20 8l-4-4L4 16zM14.5 5.5l4 4",
  more: "M9.5 6l6 6-6 6",
  expand: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
  shrink: "M20 10h-6V4M14 10l6.5-6.5M4 14h6v6M10 14l-6.5 6.5",
  go: "M5 12h14M13 6l6 6-6 6",
  unfold: "M6 9.5l6 6 6-6",
  spread: "M7 9l5-5 5 5M7 15l5 5 5-5",
  gather: "M7 4l5 5 5-5M7 20l5-5 5 5",
  talk: "M4 5.5h16v11H9.5L5.5 20v-3.5H4z",
  stage: "M12 3.5L20 8v8l-8 4.5L4 16V8zM4 8l8 4.5L20 8M12 12.5v8",
  worker:
    "M7.5 7.5h9a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM12 4v3.5M8 18.5v2M16 18.5v2M9.5 12.5h.01M14.5 12.5h.01",
  done: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M8.5 12l2.5 2.5 4.5-5",
  wrong: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M9 9l6 6M15 9l-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  cross: "M6 6l12 12M18 6L6 18",
  person:
    "M8.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M5 20c.4-3.6 3.2-6 7-6s6.6 2.4 7 6",
  clock: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M12 7v5l3.5 2",
  warning: "M12 3.5L22 20H2zM12 10v4M12 17h.01",
  info: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M12 11v5M12 8h.01",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  play: "M7 5.5L18.5 12 7 18.5z",
  lock: "M7.5 10.5h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM9.2 12a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0",
  outside: "M7 17L17 7M9 7h8v8",
  download: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14",
  send: "M12 19V5M6 11l6-6 6 6",
  add: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  conversation: "M4 5.5h16v11H9.5L5.5 20v-3.5H4z",
  // The stages of the design, each with a mark of its own.
  triage:
    "M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7",
  spec: "M9.4 12a2.6 2.6 0 1 0 5.2 0 2.6 2.6 0 1 0-5.2 0M12 9.4c0-3 4-3.5 4-6 0 0-4 .3-4 3M14.6 12c3 0 3.5 4 6 4 0 0-.3-4-3-4M12 14.6c0 3-4 3.5-4 6 0 0 4-.3 4-3M9.4 12c-3 0-3.5-4-6-4 0 0 .3 4 3 4",
  implement:
    "M11.2 12a.8.8 0 1 0 1.6 0 .8.8 0 1 0-1.6 0M3 12a9 3.6 0 1 0 18 0 9 3.6 0 1 0-18 0M7.5 4.21a9 3.6 60 1 0 9 15.58 9 3.6 60 1 0-9-15.58",
  security: "M12 3L5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6zM9.5 11.5l2 2 3.5-3.5",
  hand: "M8 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.8L5 16.5c-.8-1.3 1-2.8 2.2-1.8L8 15.5V11",
  // What somebody did to the work from outside, and that it was found where it was to go.
  merge:
    "M4.3 5.5a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M4.3 18.5a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M15.3 18.5a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M6.5 7.7v8.6M17.5 16.3V10a3 3 0 0 0-3-3H11M13 5l-2 2 2 2",
  commit: "M8.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M3 12h5.5M15.5 12H21",
  again: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4.5V9H15",
  find: "M4.5 11a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0M20 20l-3.8-3.8",
  power: "M12 3v8M6.4 6.6a8 8 0 1 0 11.2 0",
  flag: "M5 21V4M5 4c4-2 7 2 12 0v8c-5 2-8-2-12 0",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  pin: "M12 21v-7M8.5 3h7l-1 6.5 2.5 3v1.5H7V12.5L9.5 9.5z",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  folder: "M3.5 6.5h6l2 2.5h9V19h-17z",
  trigger:
    "M4.3 5.5a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M4.3 18.5a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M15.3 7.5a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M6.5 7.7v8.6M17.5 9.7c0 4-4.5 4.3-6.5 6",
  // What the application promises, and how the numbers of it compare.
  target:
    "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M11.6 12a.4.4 0 1 0 .8 0 .4.4 0 1 0-.8 0",
  bars: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6",
  // What the runtime does itself, and a command it runs.
  runtime:
    "M8.8 12a3.2 3.2 0 1 0 6.4 0 3.2 3.2 0 1 0-6.4 0M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9",
  // What an agent did or thought, in its conversation.
  stack:
    "M12 4l8.5 4.5L12 13 3.5 8.5zM4.5 12.5L12 16.5l7.5-4M4.5 16.5L12 20.5l7.5-4",
  image: "M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5 5 4.5M15 9.2h.01",
  globe:
    "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17",
  plug: "M9 3.5V8M15 3.5V8M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v3.5",
  list: "M4 6.5l1.5 1.5L8 5.5M11.5 7H20M4 13l1.5 1.5L8 12M11.5 13.5H20M11.5 19H20M5 19h1.5",
  think:
    "M9 17.5h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9c.6.5.9 1.1.9 1.9h5.200c0-.8.3-1.4.9-1.9A6 6 0 0 0 12 3.5z",
  braces:
    "M9 4c-2.5 0-3 1-3 3v2.5C6 11 5.5 12 4 12c1.5 0 2 1 2 2.5V17c0 2 .5 3 3 3M15 4c2.5 0 3 1 3 3v2.5c0 1.5.5 2.5 2 2.5-1.5 0-2 1-2 2.5V17c0 2-.5 3-3 3",
  terminal:
    "M5.5 4.5h13A2.5 2.5 0 0 1 21 7v10a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17V7a2.5 2.5 0 0 1 2.5-2.5zM7.5 9.5l3 2.5-3 2.5",
};

export type RecordIconName = keyof typeof DRAWN;

/** Beside words, or in a control that has a name, so it is hidden from a screen reader. */
export const RecordIcon = (props: { readonly name: RecordIconName }) => (
  <svg
    className="kit-icon ofs-record-page-icon"
    data-icon={props.name}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path d={DRAWN[props.name]} />
  </svg>
);
